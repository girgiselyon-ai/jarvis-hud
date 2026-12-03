/** Build/run outcomes not yet announced (relay-once, same pattern as paidResultsNote):
 *  a run that finished or failed is told to the user briefly, with the real file list -
 *  he never has to ask whether a build finished.
 *
 *  Shared by two channels, whichever reaches the run first announces it exactly once:
 *  - the chat reply path (api/chat.ts attaches them as runResults on his next message);
 *  - the proactive NOTIFY poll (api/companion.ts run_announce), so the announcement
 *    lands within one poll even when he writes nothing.
 *  The server-side `announced` flag is the single dedupe point for both. */
export interface RunResult {
  id: string;
  status: string;
  goal: string;
  title: string;
  saved: string;
  files: string[];
  report: string;
  error: string;
}

const toResult = (r: any): RunResult => ({
  id: String(r._id ?? ''),
  status: String(r.status ?? ''),
  goal: String(r.project || r.goal || '').slice(0, 90),
  title: String(r.title ?? '').slice(0, 80),
  saved: String(r.saved ?? '').slice(0, 120),
  files: (Array.isArray(r.files) ? r.files.map((f: unknown) => String(f)).slice(0, 12) : []),
  report: String(r.report ?? '').slice(0, 400),
  error: String(r.error ?? '').slice(0, 160),
});

/** opts.sinceMs limits to runs finished at/after that time (ISO updatedAt);
 *  the poll path uses it so long-finished historical runs never flood a fresh session. */
async function findUnannounced(db: any, opts: { sinceMs?: number }): Promise<any[]> {
  const filter: Record<string, unknown> = { status: { $in: ['done', 'failed'] }, announced: { $ne: true } };
  if (opts.sinceMs) filter.updatedAt = { $gte: new Date(opts.sinceMs).toISOString() };
  return db.collection('runs').find(filter).sort({ updatedAt: 1 }).limit(3).toArray();
}

/** Mark runs announced. Only called AFTER the client has actually rendered them (poll path)
 *  or when the reply payload carrying them is assembled (chat path). */
export async function markRunsAnnounced(db: any, ids: string[]): Promise<void> {
  try {
    const clean = (Array.isArray(ids) ? ids : []).map((x) => String(x)).filter((x) => /^run-[\w-]+$/.test(x)).slice(0, 10);
    if (clean.length) await db.collection('runs').updateMany({ _id: { $in: clean } }, { $set: { announced: true } });
  } catch { /* the next collect retries */ }
}

/** Reset one run's announced flag so its result is announced again (recovery after a render loss). */
export async function unannounceRun(db: any, id: string): Promise<{ ok: boolean }> {
  try {
    const clean = String(id ?? '');
    if (!/^run-[\w-]+$/.test(clean)) return { ok: false };
    await db.collection('runs').updateOne({ _id: clean }, { $set: { announced: false } });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Peek without marking: the poll path (run_announce) renders first, then confirms via run_announced.
 *  A peeked run that never gets confirmed stays unannounced, so a lost render never loses the announcement. */
export async function peekRunResults(db: any, opts: { sinceMs?: number } = {}): Promise<RunResult[]> {
  try {
    return (await findUnannounced(db, opts)).map(toResult);
  } catch {
    return [];
  }
}

/** Finished runs not yet announced, marked announced once collected (chat reply path: the reply
 *  payload itself carries them, so collection and delivery are one assembly step). */
export async function collectRunResults(db: any, opts: { sinceMs?: number } = {}): Promise<RunResult[]> {
  try {
    const done = await findUnannounced(db, opts);
    if (done.length) await markRunsAnnounced(db, done.map((r) => String(r._id)));
    return done.map(toResult);
  } catch {
    return [];
  }
}
