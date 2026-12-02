/**
 * Stage 15: proactivity. JARVIS notices and reminds on its own instead of only
 * waiting for commands. runProactiveScan rides the EXISTING scheduler door in
 * api/tasks.ts (the same tick that fires reminders and due promises — no new
 * cron, no new workflow) and raises one deduped NOTIFY notice per finding:
 *
 *  - proactive_key_failing:      a provider fell over >= 3 times in 24h (brain_fallback
 *                                audits); renew its key or reorder the chain. Once per day per provider.
 *  - proactive_promise_upcoming: an open promise is due within the next 24h. Once per promise.
 *  - proactive_task_failed:      a task failed in the last 24h. Once per day per task.
 *
 * Paid-quota thresholds are already covered by the stage-5 usage alerts
 * (25/50/75/90/99%); this scan deliberately does not duplicate them.
 * Every notice is a real net_audit row (type added to notify-events NOTICE_TYPES),
 * so it shows in the NOTIFY bell through the existing path.
 */
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Inserts one audit notice, at most once per dedupe key. True when it fired. */
async function noticeOnce(db: any, key: string, type: string, target: string, detail: string): Promise<boolean> {
  const col = db.collection('proactive_notices');
  if (await col.findOne({ _id: key })) return false;
  const at = new Date().toISOString();
  await col.insertOne({ _id: key, type, target, detail, at });
  await brainAudit(db, type, target, detail);
  return true;
}

export interface ProactiveReport {
  keysFailing: number;
  promisesUpcoming: number;
  tasksFailed: number;
}

export async function runProactiveScan(db: any): Promise<ProactiveReport> {
  const now = Date.now();
  const dayAgo = new Date(now - DAY_MS).toISOString();
  const today = new Date(now).toISOString().slice(0, 10);
  const out: ProactiveReport = { keysFailing: 0, promisesUpcoming: 0, tasksFailed: 0 };

  // 1. Providers that keep falling over: >= 3 brain_fallback audits in the last 24h.
  try {
    const falls: Doc[] = await db.collection('net_audit').find({ type: 'brain_fallback', at: { $gte: dayAgo } }).limit(500).toArray();
    const byProvider = new Map<string, number>();
    for (const f of falls) {
      const t = String(f.target ?? '');
      if (!t) continue;
      byProvider.set(t, (byProvider.get(t) ?? 0) + 1);
    }
    for (const [provider, n] of byProvider) {
      if (n < 3) continue;
      if (await noticeOnce(db, `keyfailing:${provider}:${today}`, 'proactive_key_failing', provider, `${provider} failed ${n} times in the last 24h - renew its key or reorder the brain chain`)) out.keysFailing += 1;
    }
  } catch { /* the scan never breaks the tick */ }

  // 2. Promises coming up: open, due within the next 24h.
  try {
    const soon = new Date(now + DAY_MS).toISOString();
    const open: Doc[] = await db.collection('promises').find({ status: 'open', dueAt: { $ne: null } }).toArray();
    for (const p of open) {
      const due = String(p.dueAt ?? '');
      if (!due || due <= new Date(now).toISOString() || due > soon) continue;
      if (await noticeOnce(db, `promise_upcoming:${String(p._id)}`, 'proactive_promise_upcoming', String(p._id), `coming up within 24h: ${String(p.text ?? '').slice(0, 120)}`)) out.promisesUpcoming += 1;
    }
  } catch { /* keep scanning */ }

  // 3. Tasks that failed in the last 24h.
  try {
    const failed: Doc[] = await db.collection('tasks').find({ status: 'failed' }).limit(200).toArray();
    for (const t of failed) {
      const stamp = String(t.updatedAt ?? t.createdAt ?? '');
      if (!stamp || stamp < dayAgo) continue;
      if (await noticeOnce(db, `taskfailed:${String(t._id)}:${today}`, 'proactive_task_failed', String(t._id), `task failed: ${String(t.title ?? t.goal ?? t._id).slice(0, 120)}`)) out.tasksFailed += 1;
    }
  } catch { /* keep scanning */ }

  return out;
}
