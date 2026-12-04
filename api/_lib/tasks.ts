// Task engine. Idea inspired by Mark-LVII (CC BY-NC 4.0), see NOTICE.md. Independent TypeScript implementation.
import { collection } from './data/collections.js';
import { parseTask } from './data/contracts.js';
import { writeAudit } from './data/audit.js';
import { IDENTITY } from './identity.js';
import crypto from 'node:crypto';
import { brainAudit } from './brain.js';
import { dispatch } from './gateway.js';
import { MAX_SOURCES, extractQuotes, fetchPage, verifyQuote } from './research.js';

let fetcher: any = undefined;
/** Test hook: replace the page fetcher. */
export const setFetcher = (f: any) => {
  fetcher = f;
};

type Doc = Record<string, any>;

/** The tasks collection, reached through the one registry so the name is declared in a single place. */
const tasksCol = (db: any): any => collection(db, 'tasks').raw;

/** One contract warning per instance: the panel polls this list, and a bad row must not fill the audit. */
let warnedTaskContract = false;
export const MAX_STEPS = 8;

export interface TaskInput {
  goal: string;
  provider?: string;
  maxSteps?: number;
  maxUsd?: number;
  agentId?: string;
  urls?: string[];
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
  const urls = Array.isArray(i.urls) ? [...new Set(i.urls.map((u) => clip(u, 500).trim()).filter(Boolean))].slice(0, MAX_SOURCES) : [];
  const id = crypto.randomUUID();
  const t: Doc = {
    kind: urls.length ? 'research' : 'task',
    urls,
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
  await tasksCol(db).insertOne(t);
  await brainAudit(db, 'task_created', t.provider, goal.slice(0, 60));
  return { ok: true, task: t };
}

export async function control(db: any, id: string, action: 'pause' | 'resume' | 'stop' | 'steer', note?: string): Promise<Doc> {
  const col = tasksCol(db);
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

/** Delete a task outright. Live tasks (queued/running/paused) refuse: stop them first. */
export async function deleteFinishedTasks(db: any): Promise<Doc> {
  const col = tasksCol(db);
  const finished: Doc[] = await col.find({ status: { $nin: ['queued', 'running', 'paused'] } }).limit(200).toArray();
  for (const t of finished) {
    await col.deleteOne({ _id: t._id });
    await brainAudit(db, 'task_deleted', t.provider, `${String(t.goal ?? '').slice(0, 60)} (${String(t._id).slice(0, 8)})`);
  }
  await brainAudit(db, 'tasks_cleared', 'system', `${finished.length} finished task(s) removed`);
  return { ok: true, deleted: finished.length };
}

export async function deleteTask(db: any, id: string): Promise<Doc> {
  const col = tasksCol(db);
  const t: Doc | null = await col.findOne({ _id: id });
  if (!t) return { ok: false, error: 'task not found' };
  if (['queued', 'running', 'paused'].includes(t.status)) return { ok: false, error: `task is ${t.status} - stop it before deleting` };
  await col.deleteOne({ _id: id });
  await brainAudit(db, 'task_deleted', t.provider, `${String(t.goal ?? '').slice(0, 60)} (${id.slice(0, 8)})`);
  return { ok: true };
}

const parsePlan = (text: string, max: number): string[] =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter((l) => l.length > 3 && !l.startsWith('['))
    .slice(0, max);

/** done = at least one quote and every quote checked against the saved page. unverified = anything else. */
export function buildReport(t: Doc): Doc {
  const steps: Doc[] = t.steps ?? [];
  const verified = steps.reduce((a, s) => a + (s.verified?.length ?? 0), 0);
  const unverified = steps.reduce((a, s) => a + (s.unverified?.length ?? 0), 0);
  const failed = steps.filter((s) => s.error).length;
  const outcome = verified > 0 && unverified === 0 && failed === 0 ? 'done' : 'unverified';
  return { outcome, report: { verified, unverified, failedSources: failed, sources: steps.map((s) => ({ url: s.url, title: s.title, error: s.error ?? null, verified: s.verified ?? [], unverified: s.unverified ?? [] })) } };
}

/** Execute exactly one checkpointed step. State lives in the database, so a restart resumes where it stopped. */
export async function tick(db: any, id: string): Promise<Doc> {
  const col = tasksCol(db);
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
    const final = { ...set, ...keep };
    await col.updateOne({ _id: id }, { $set: { ...final, lockUntil: 0, updatedAt: now() } });
    if (final.status === 'done') await brainAudit(db, 'task_done', t.provider, String(t.goal ?? '').slice(0, 60));
    else if (final.status === 'failed') await brainAudit(db, 'task_failed', t.provider, String(final.error ?? '').slice(0, 100));
    return { ok: true, task: await col.findOne({ _id: id }) };
  };
  const role = `${IDENTITY}\n\n` + (t.agentPrompt ? `You are the agent "${t.agentName}". Instructions:\n${t.agentPrompt}\n\n` : '');
  const notes = (t.notes ?? []).map((n: Doc) => `- ${n.text}`).join('\n');
  const prior = (t.steps ?? []).map((s: Doc, i: number) => `${i + 1}. ${s.title}: ${clip(s.result, 300)}`).join('\n');

  if (t.kind === 'research') {
    if (t.phase === 'plan') return finish({ phase: 'steps', plan: t.urls.map((u: string) => `Read ${u}`), status: 'queued' });
    const k = (t.steps ?? []).length;
    if (k >= t.urls.length) return finish({ status: 'done', phase: 'done', finishedAt: now(), ...buildReport(t) });
    const url = t.urls[k];
    const got = await fetchPage(url, fetcher);
    let step: Doc;
    if (!got.ok) {
      step = { n: k + 1, title: `Read ${url}`, result: `Could not read: ${got.error}`, url, error: got.error, verified: [], unverified: [], at: now() };
    } else {
      const text = got.page.text;
      const r = await dispatch(db, { provider: t.provider, agentId: t.agentName ? String(t.agentName) : undefined, sensitivity: 'internal', prompt: `${role}Research goal: ${t.goal}\n${notes ? `Steering notes:\n${notes}\n` : ''}Below is the saved text of one web page. Copy up to 3 sentences from it WORD FOR WORD that best help the goal. Output each on its own line, starting with QUOTE: and nothing else. If nothing helps, output NONE.\n\nPAGE (${got.page.url}):\n${text.slice(0, 6000)}` });
      if (r.status !== 'ok') {
        step = { n: k + 1, title: got.page.title, result: `Page saved, model step skipped: ${r.status} ${r.reason ?? ''}`.slice(0, 200), url: got.page.url, error: r.reason ?? r.status, verified: [], unverified: [], at: now() };
      } else {
        const qs = extractQuotes(String(r.text));
        step = { n: k + 1, title: got.page.title, result: clip(String(r.text), 1200), url: got.page.url, model: r.model, costUsd: r.costUsd ?? 0, verified: qs.filter((q) => verifyQuote(q, text)), unverified: qs.filter((q) => !verifyQuote(q, text)), at: now() };
      }
    }
    const steps = [...(t.steps ?? []), step];
    const last = steps.length >= t.urls.length;
    const nt = { ...t, steps };
    return finish({ steps, usedUsd: t.usedUsd + (step.costUsd ?? 0), status: last ? 'done' : 'queued', phase: last ? 'done' : 'steps', ...(last ? { finishedAt: now(), ...buildReport(nt) } : {}) });
  }

  if (t.phase === 'plan') {
    const r = await dispatch(db, { provider: t.provider, agentId: t.agentName ? String(t.agentName) : undefined, sensitivity: 'internal', prompt: `${role}Break this goal into at most ${t.maxSteps} short numbered steps, one per line, nothing else.\nGoal: ${t.goal}\n${notes ? `Steering notes:\n${notes}` : ''}` });
    if (r.status !== 'ok') return finish({ status: 'failed', error: `plan: ${r.status} ${r.reason ?? ''}`.slice(0, 200) });
    let plan = parsePlan(String(r.text), t.maxSteps);
    if (!plan.length) plan = ['Understand the goal', 'Work on it', 'Summarize the result'].slice(0, t.maxSteps);
    return finish({ phase: 'steps', plan, usedUsd: t.usedUsd + (r.costUsd ?? 0), status: 'queued' });
  }

  const idx = (t.steps ?? []).length;
  if (idx >= t.plan.length) {
    return finish({ status: 'done', phase: 'done', outcome: 'done', finishedAt: now() });
  }
  if (t.usedUsd >= t.maxUsd) return finish({ status: 'failed', error: 'task budget exhausted' });
  const title = t.plan[idx];
  const r = await dispatch(db, { provider: t.provider, agentId: t.agentName ? String(t.agentName) : undefined, sensitivity: 'internal', prompt: `${role}Goal: ${t.goal}\n${notes ? `Steering notes:\n${notes}\n` : ''}${prior ? `Done so far:\n${prior}\n` : ''}Now do step ${idx + 1} of ${t.plan.length}: ${title}\nAnswer in under 120 words.` });
  if (r.status !== 'ok') return finish({ status: 'failed', error: `step ${idx + 1}: ${r.status} ${r.reason ?? ''}`.slice(0, 200) });
  const step = { n: idx + 1, title, result: clip(String(r.text), 1500), model: r.model, costUsd: r.costUsd ?? 0, at: now() };
  const steps = [...(t.steps ?? []), step];
  const last = steps.length >= t.plan.length;
  return finish({
    steps,
    usedUsd: t.usedUsd + step.costUsd,
    status: last ? 'done' : 'queued',
    phase: last ? 'done' : 'steps',
    ...(last ? { outcome: 'done', finishedAt: now() } : {}),
  });
}

export async function listTasks(db: any): Promise<Doc[]> {
  const rows: Doc[] = await tasksCol(db).find({}).sort({ createdAt: -1 }).limit(30).toArray();
  // Checked against the written contract on the way out; a row that fails it is still listed, and the problem is
  // written to the audit once rather than hiding a task from him.
  const bad = rows.filter((r) => !parseTask(r).ok);
  if (bad.length && !warnedTaskContract) {
    warnedTaskContract = true;
    await writeAudit(db, { type: 'task_contract', target: 'tasks', detail: `${bad.length} row(s): ${String(bad[0]._id)}` });
  }
  return rows.map((r) => ({ ...r, id: r._id }));
}

/** Used by the scheduler door: advance live tasks by a few checkpointed steps (bounded, one task at a time per call). Concurrency and step budget are user settings (net_policy 'scheduler'), not a hardcoded free-tier assumption. */
export async function advanceTasks(db: any, maxSteps?: number): Promise<number> {
  const cfg: Doc | null = await db.collection('net_policy').findOne({ _id: 'scheduler' });
  const maxLive = Math.min(11, Math.max(1, Math.floor(Number(cfg?.maxLive) || 3)));
  const budget = Math.min(60, Math.max(1, Math.floor(Number(maxSteps ?? cfg?.maxStepsPerTick) || 6)));
  const live: Doc[] = await tasksCol(db).find({ status: { $in: ['queued', 'running'] } }).sort({ createdAt: 1 }).limit(maxLive).toArray();
  let n = 0;
  for (const t of live) {
    while (n < budget) {
      const r = await tick(db, t._id);
      if (r.idle) break;
      n++;
    }
  }
  return n;
}
