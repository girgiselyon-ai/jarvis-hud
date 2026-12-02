import { gwWatchTick } from './_lib/gworkspace.js';
import crypto from 'node:crypto';
import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { deleteAgent, listAgents, saveAgent, setAgentStatus } from './_lib/agents.js';
import { listDigests, saveDigest } from './_lib/digest.js';
import { listRoutines, runDue, saveQuiet, saveRoutine, setRoutine } from './_lib/routines.js';
import { advanceTasks, control, createTask, deleteFinishedTasks, deleteTask, listTasks, tick } from './_lib/tasks.js';
import { advanceRuns } from './_lib/runner.js';
import { fireDueReminders } from './_lib/reminders.js';
import { fireDuePromises } from './_lib/promises.js';
import { runProactiveScan } from './_lib/proactive.js';

/** Constant-time check of the external scheduler's secret. No secret configured means the cron door is shut. */
export function cronAuthorized(header: unknown, secret: string | undefined): boolean {
  if (!secret || secret.length < 24) return false;
  const given = String(header ?? '').replace(/^Bearer\s+/i, '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  // External scheduler door: one action only (start due routines). Everything else needs a normal session.
  if (req.headers?.['x-cron-secret'] !== undefined || req.query?.cron !== undefined) {
    if (!cronAuthorized(req.headers?.['x-cron-secret'], process.env.CRON_SECRET)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    try {
      const db = await getDb();
      if (!db) {
        res.status(503).json({ error: 'Store not configured' });
        return;
      }
      const out = await runDue(db);
      // Also advance any live task a few steps so scheduled routines finish with the HUD closed.
      res.status(200).json({ ...out, advanced: await advanceTasks(db), runs: await advanceRuns(db), gw: await gwWatchTick(db).catch(() => ({ skipped: 'error' })), reminders: await fireDueReminders(db), promises: await fireDuePromises(db), proactive: await runProactiveScan(db) });
    } catch (e: any) {
      await resetDb();
      res.status(502).json({ error: 'store unreachable' });
    }
    return;
  }
  if (!(await requireSession(req, res))) return;
  try {
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'Store not configured' });
      return;
    }
    if (req.method === 'GET') {
      res.status(200).json({ tasks: await listTasks(db), agents: await listAgents(db), ...(await listRoutines(db)), ...(await listDigests(db)) });
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const b = req.body ?? {};
    const id = String(b.id ?? '');
    if (b.action === 'create') res.status(200).json(await createTask(db, { goal: String(b.goal ?? ''), provider: b.provider, maxSteps: b.maxSteps, maxUsd: b.maxUsd, agentId: b.agentId, urls: Array.isArray(b.urls) ? b.urls.map(String) : [] }));
    else if (b.action === 'agent_save') res.status(200).json(await saveAgent(db, String(b.source ?? ''), b.id ? String(b.id) : undefined));
    else if (b.action === 'agent_approve') res.status(200).json(await setAgentStatus(db, id, 'approved'));
    else if (b.action === 'agent_unapprove') res.status(200).json(await setAgentStatus(db, id, 'draft'));
    else if (b.action === 'agent_delete') res.status(200).json(await deleteAgent(db, id));
    else if (b.action === 'routine_save') res.status(200).json(await saveRoutine(db, b));
    else if (['routine_enable', 'routine_disable', 'routine_delete'].includes(b.action)) res.status(200).json(await setRoutine(db, id, b.action.slice(8)));
    else if (b.action === 'digest_save') res.status(200).json(await saveDigest(db, b));
    else if (b.action === 'quiet_save') res.status(200).json(await saveQuiet(db, b));
    else if (b.action === 'routines_due') res.status(200).json(await runDue(db));
    else if (b.action === 'tick') res.status(200).json(await tick(db, id));
    else if (['pause', 'resume', 'stop', 'steer'].includes(b.action)) res.status(200).json(await control(db, id, b.action, b.note));
    else if (b.action === 'delete') res.status(200).json(b.confirm === true ? await deleteTask(db, id) : { ok: false, error: 'delete needs confirm' });
    else if (b.action === 'delete_finished') res.status(200).json(b.confirm === true ? await deleteFinishedTasks(db) : { ok: false, error: 'delete needs confirm' });
    else res.status(400).json({ error: 'unknown action' });
  } catch (e: any) {
    await resetDb();
    res.status(502).json({ error: 'Task store unreachable', detail: String(e?.message ?? e).slice(0, 100) });
  }
}
