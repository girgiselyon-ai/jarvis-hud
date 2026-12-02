/** Manus brain (stage C): Manus API v2 is task-based, not chat (open.manus.ai/docs/v2). A "chat" turn becomes
 *  a task: create (task.create), poll (task.detail), read the answer (task.listMessages). Auth is the
 *  x-manus-api-key header. Replies are honestly labeled: an unfinished task says so and gives its task_url,
 *  and a finished earlier task is reported on the next turn. Credits are the user's own; credit_usage from
 *  task.detail is recorded on the job row. */
import { masterKey, openSecret } from './brain.js';

type Doc = Record<string, any>;
const BASE = 'https://api.manus.ai';
const POLL_MS = 5000;
const MAX_WAIT_MS = 40000;

async function audit(db: any, type: string, target: string, detail = ''): Promise<void> {
  try { await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target: target.slice(0, 120), detail: detail.slice(0, 160) }); } catch { /* the audit never blocks a reply */ }
}

/** The saved Manus key wins over a server env key. 'off' when a saved key exists but the provider is off or unreadable. */
export async function manusKey(db: any): Promise<string | 'off' | null> {
  const c: Doc | null = await db.collection('net_credentials').findOne({ _id: 'manus' });
  if (!c) return process.env.MANUS_API_KEY ?? null;
  const pol: Doc | null = await db.collection('net_policy').findOne({ _id: 'manus' });
  const mk = masterKey();
  if (!pol?.enabled || !mk) return 'off';
  try {
    return openSecret('manus', c, mk) || 'off';
  } catch {
    return 'off';
  }
}

/** Cheap authenticated read used by KEYS & LIMITS TEST (task.list is the documented list endpoint). */
export async function manusVerify(secret: string): Promise<'verified' | 'failed'> {
  try {
    const r = await fetch(`${BASE}/v2/task.list`, { headers: { 'x-manus-api-key': secret.trim() }, signal: AbortSignal.timeout(8000) });
    return r.ok ? 'verified' : 'failed';
  } catch {
    return 'failed';
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface ManusReply {
  status: 'done' | 'pending' | 'failed';
  text?: string;
  taskId?: string;
  taskUrl?: string;
  creditUsage?: number;
  error?: string;
}

async function taskDetail(key: string, taskId: string): Promise<Doc | null> {
  try {
    const r = await fetch(`${BASE}/v2/task.detail?task_id=${encodeURIComponent(taskId)}`, { headers: { 'x-manus-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const j: Doc = await r.json();
    return (j?.task as Doc) ?? null;
  } catch {
    return null;
  }
}

async function lastAssistantText(key: string, taskId: string): Promise<{ text?: string; error?: string }> {
  try {
    const r = await fetch(`${BASE}/v2/task.listMessages?task_id=${encodeURIComponent(taskId)}&order=desc&limit=10`, { headers: { 'x-manus-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { error: `listMessages said ${r.status}` };
    const j: Doc = await r.json();
    const msgs: Doc[] = Array.isArray(j?.messages) ? j.messages : Array.isArray(j?.data) ? j.data : [];
    for (const m of msgs) {
      const em = m?.error_message;
      if (em?.content) return { error: String(em.content).slice(0, 300) };
      const am = m?.assistant_message;
      if (typeof am?.content === 'string' && am.content.trim()) return { text: am.content.trim().slice(0, 6000) };
    }
    return {};
  } catch {
    return { error: 'listMessages unreachable' };
  }
}

/** One status check for a stored task; updates its row when it finished. */
export async function manusCheck(db: any, key: string, taskId: string): Promise<{ state: 'running' | 'done' | 'failed'; text?: string; error?: string; creditUsage?: number }> {
  const t = await taskDetail(key, taskId);
  if (!t) return { state: 'running' };
  const status = String(t.status ?? 'running');
  if (status === 'completed') {
    const a = await lastAssistantText(key, taskId);
    if (a.error) {
      await db.collection('manus_tasks').updateOne({ _id: taskId }, { $set: { status: 'failed', error: a.error, doneAt: new Date().toISOString() } });
      return { state: 'failed', error: a.error, creditUsage: Number(t.credit_usage ?? 0) || undefined };
    }
    if (a.text) {
      await db.collection('manus_tasks').updateOne({ _id: taskId }, { $set: { status: 'done', result: a.text.slice(0, 500), creditUsage: Number(t.credit_usage ?? 0) || 0, doneAt: new Date().toISOString() } });
      return { state: 'done', text: a.text, creditUsage: Number(t.credit_usage ?? 0) || undefined };
    }
    return { state: 'running' }; // completed but the answer message is not visible yet
  }
  if (status === 'error') {
    const a = await lastAssistantText(key, taskId);
    const why = a.error ?? 'Manus marked the task as error';
    await db.collection('manus_tasks').updateOne({ _id: taskId }, { $set: { status: 'failed', error: why, doneAt: new Date().toISOString() } });
    return { state: 'failed', error: why, creditUsage: Number(t.credit_usage ?? 0) || undefined };
  }
  return { state: 'running' };
}

/** Ask Manus something as a chat reply. Waits up to MAX_WAIT_MS, then honestly hands back the pending task. */
export async function manusAsk(db: any, prompt: string): Promise<ManusReply> {
  const key = await manusKey(db);
  if (key === 'off') return { status: 'failed', error: 'Manus is switched off in KEYS & LIMITS' };
  if (!key) return { status: 'failed', error: 'no Manus key - save one in KEYS & LIMITS' };
  let created: Doc = {};
  try {
    const r = await fetch(`${BASE}/v2/task.create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-manus-api-key': key },
      body: JSON.stringify({ message: { content: [{ type: 'text', text: prompt.slice(0, 4000), visibility: 'visible' }] } }),
      signal: AbortSignal.timeout(15_000),
    });
    created = await r.json().catch(() => ({}));
    if (!r.ok || !created?.task_id) {
      await audit(db, 'manus_task_failed', prompt.slice(0, 60), `task.create said ${r.status}`);
      return { status: 'failed', error: `Manus task.create said ${r.status}` };
    }
  } catch {
    await audit(db, 'manus_task_failed', prompt.slice(0, 60), 'task.create unreachable');
    return { status: 'failed', error: 'Manus is unreachable' };
  }
  const taskId = String(created.task_id);
  const taskUrl = String(created.task_url ?? '');
  await db.collection('manus_tasks').updateOne({ _id: taskId }, { $set: { prompt: prompt.slice(0, 500), status: 'running', taskUrl, createdAt: new Date().toISOString() } }, { upsert: true });
  await audit(db, 'manus_task_started', taskId, prompt.slice(0, 80));
  const t0 = Date.now();
  while (Date.now() - t0 < MAX_WAIT_MS) {
    await sleep(POLL_MS);
    const c = await manusCheck(db, key, taskId);
    if (c.state === 'done') {
      await audit(db, 'manus_task_done', taskId, `${(c.text ?? '').length} chars${c.creditUsage !== undefined ? `, ${c.creditUsage} credits` : ''}`);
      return { status: 'done', text: c.text, taskId, taskUrl, creditUsage: c.creditUsage };
    }
    if (c.state === 'failed') {
      await audit(db, 'manus_task_failed', taskId, String(c.error ?? '').slice(0, 120));
      return { status: 'failed', error: c.error, taskId, taskUrl };
    }
  }
  return { status: 'pending', taskId, taskUrl };
}

/** Sweep tasks still marked running; returns one-line notes for the ones that just finished. */
export async function manusSweep(db: any): Promise<string[]> {
  const key = await manusKey(db);
  if (!key || key === 'off') return [];
  const rows: Doc[] = await db.collection('manus_tasks').find({ status: 'running' }).toArray();
  const notes: string[] = [];
  for (const r of rows.slice(0, 5)) {
    const c = await manusCheck(db, key, String(r._id));
    if (c.state === 'done') notes.push(`Manus task ${String(r._id)} finished: ${String(c.text ?? '').slice(0, 400)}`);
    else if (c.state === 'failed') notes.push(`Manus task ${String(r._id)} failed: ${String(c.error ?? '').slice(0, 200)}`);
  }
  return notes;
}
