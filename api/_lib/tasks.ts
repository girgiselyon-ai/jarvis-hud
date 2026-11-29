// Task engine. Idea inspired by Mark-LVII (CC BY-NC 4.0), see NOTICE.md. Independent TypeScript implementation.
import crypto from 'node:crypto';
import { brainAudit } from './brain.js';
import { dispatch } from './gateway.js';

type Doc = Record<string, any>;
export const MAX_STEPS = 8;

export interface TaskInput {
  goal: string;
  provider?: string;
  maxSteps?: number;
  maxUsd?: number;
  agentId?: string;
}

const now = () => new Date().toISOString();
const clip = (s: string, n: number) => String(s ?? '').slice(0, n);

export async function createTask(db: any, i: TaskInput): Promise<Doc> {
  const goal = clip(i.goal, 1000).trim();
  if (!goal) return { ok: false, error: 'goal is empty' };
  let ag: Doc | null = null;
  if (i.agentId) {
    ag = await db.collection('agents_md').findOne({ _id: String(i.agentId) });
    if (!ag) return { ok: false, error: 'agent not found' };
    if (ag.status !== 'approved') return { ok: false, error: 'agent is still a DRAFT, approve it first' };
  }
  const id = crypto.randomUUID();
  const t: Doc = {
    _id: id,
    goal,
    provider: clip(ag?.provider || i.provider || 'groq', 30),
    agentName: ag?.name ?? null,
    agentPrompt: ag ? clip(ag.prompt, 4000) : '',
    agentId: i.agentId ? clip(i.agentId, 80) : null,
    status: 'queued',
    phase: 'plan',
    steps: [],
    plan: [],
    notes: [],
    maxSteps: Math.min(MAX_STEPS, Math.max(1, Number(i.maxSteps) || ag?.maxSteps || 5)),
    maxUsd: Number.isFinite(Number(i.maxUsd)) ? Number(i.maxUsd) : ag?.maxUsd ?? 0.1,
    usedUsd: 0,
    createdAt: now(),
    updatedAt: now(),
  };
  await db.collection('tasks').insertOne(t);
  await brainAudit(db, 'task_created', t.provider, goal.slice(0, 60));
  return { ok: true, task: t };
}

export async function control(db: any, id: string, action: 'pause' | 'resume' | 'stop' | 'steer', note?: string): Promise<Doc> {
  const col = db.collection('tasks');
  const t: Doc | null = await col.findOne({ _id: id });
  if (!t) return { ok: false, error: 'task not found' };
  if (['done', 'stopped', 'failed'].includes(t.status)) return { ok: false, error: `task already ${t.status}` };
  const set: Doc = { updatedAt: now() };
  if (action === 'pause') set.status = 'paused';
  if (action === 'resume') set.status = 'queued';
  if (action === 'stop') set.status = 'stopped';
  if (action === 'steer') {
    const n = clip(note ?? '', 400).trim();
    if (!n) return { ok: false, error: 'steer note is empty' };
    set.notes = [...(t.notes ?? []), { at: now(), text: n }].slice(-10);
  }
  await col.updateOne({ _id: id }, { $set: set });
  await brainAudit(db, `task_${action}`, t.provider, id.slice(0, 8));
  return { ok: true };
}

const parsePlan = (text: string, max: number): string[] =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter((l) => l.length > 3 && !l.startsWith('['))
    .slice(0, max);

/** Execute exactly one checkpointed step. State lives in the database, so a restart resumes where it stopped. */
export async function tick(db: any, id: string): Promise<Doc> {
  const col = db.collection('tasks');
  const t: Doc | null = await col.findOne({ _id: id });
  if (!t) return { ok: false, error: 'task not found' };
  if (t.status !== 'queued' && t.status !== 'running') return { ok: true, task: t, idle: true };
  // Claim the step: only one runner may advance a task at a time.
  const lockUntil = Date.now() + 40000;
  if (t.lockUntil && t.lockUntil > Date.now()) return { ok: true, task: t, idle: true, busy: true };
  await col.updateOne({ _id: id }, { $set: { status: 'running', lockUntil, updatedAt: now() } });

  const finish = async (set: Doc): Promise<Doc> => {
    // Re-read so a pause, stop or steer that arrived mid-step wins over the stale copy.
    const cur: Doc | null = await col.findOne({ _id: id });
    const keep = cur && ['paused', 'stopped'].includes(cur.status) ? { status: cur.status } : {};
    await col.updateOne({ _id: id }, { $set: { ...set, ...keep, lockUntil: 0, updatedAt: now() } });
    return { ok: true, task: await col.findOne({ _id: id }) };
  };
  const role = t.agentPrompt ? `You are the agent "${t.agentName}". Instructions:\n${t.agentPrompt}\n\n` : '';
  const notes = (t.notes ?? []).map((n: Doc) => `- ${n.text}`).join('\n');
  const prior = (t.steps ?? []).map((s: Doc, i: number) => `${i + 1}. ${s.title}: ${clip(s.result, 300)}`).join('\n');

  if (t.phase === 'plan') {
    const r = await dispatch(db, { provider: t.provider, sensitivity: 'internal', prompt: `${role}Break this goal into at most ${t.maxSteps} short numbered steps, one per line, nothing else.\nGoal: ${t.goal}\n${notes ? `Steering notes:\n${notes}` : ''}` });
    if (r.status !== 'ok') return finish({ status: 'failed', error: `plan: ${r.status} ${r.reason ?? ''}`.slice(0, 200) });
    let plan = parsePlan(String(r.text), t.maxSteps);
    const mock = r.mock === true;
    if (!plan.length) plan = ['Understand the goal', 'Work on it', 'Summarize the result'].slice(0, t.maxSteps);
    return finish({ phase: 'steps', plan, mock: mock || t.mock === true, usedUsd: t.usedUsd + (r.costUsd ?? 0), status: 'queued' });
  }

  const idx = (t.steps ?? []).length;
  if (idx >= t.plan.length) {
    return finish({ status: 'done', phase: 'done', outcome: t.mock ? 'mock' : 'done', finishedAt: now() });
  }
  if (t.usedUsd >= t.maxUsd) return finish({ status: 'failed', error: 'task budget exhausted' });
  const title = t.plan[idx];
  const r = await dispatch(db, { provider: t.provider, sensitivity: 'internal', prompt: `${role}Goal: ${t.goal}\n${notes ? `Steering notes:\n${notes}\n` : ''}${prior ? `Done so far:\n${prior}\n` : ''}Now do step ${idx + 1} of ${t.plan.length}: ${title}\nAnswer in under 120 words.` });
  if (r.status !== 'ok') return finish({ status: 'failed', error: `step ${idx + 1}: ${r.status} ${r.reason ?? ''}`.slice(0, 200) });
  const step = { n: idx + 1, title, result: clip(String(r.text), 1500), mock: r.mock === true, model: r.model, costUsd: r.costUsd ?? 0, at: now() };
  const steps = [...(t.steps ?? []), step];
  const last = steps.length >= t.plan.length;
  return finish({
    steps,
    usedUsd: t.usedUsd + step.costUsd,
    status: last ? 'done' : 'queued',
    phase: last ? 'done' : 'steps',
    ...(last ? { outcome: t.mock || step.mock ? 'mock' : 'done', finishedAt: now() } : {}),
  });
}

export async function listTasks(db: any): Promise<Doc[]> {
  const rows: Doc[] = await db.collection('tasks').find({}).sort({ createdAt: -1 }).limit(30).toArray();
  return rows.map((r) => ({ ...r, id: r._id }));
}
