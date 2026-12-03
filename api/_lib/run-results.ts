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
  status: string;
  goal: string;
  title: string;
  saved: string;
  files: string[];
  report: string;
  error: string;
}

/** Finished runs not yet announced, marked announced once collected.
 *  opts.sinceMs limits collection to runs finished at/after that time (ISO updatedAt);
 *  the poll path uses it so long-finished historical runs never flood a fresh session. */
export async function collectRunResults(db: any, opts: { sinceMs?: number } = {}): Promise<RunResult[]> {
  try {
    const filter: Record<string, unknown> = { status: { $in: ['done', 'failed'] }, announced: { $ne: true } };
    if (opts.sinceMs) filter.updatedAt = { $gte: new Date(opts.sinceMs).toISOString() };
    const done: any[] = await db.collection('runs').find(filter).sort({ updatedAt: 1 }).limit(3).toArray();
    if (done.length) await db.collection('runs').updateMany({ _id: { $in: done.map((r) => r._id) } }, { $set: { announced: true } });
    return done.map((r): RunResult => ({
      status: String(r.status ?? ''),
      goal: String(r.project || r.goal || '').slice(0, 90),
      title: String(r.title ?? '').slice(0, 80),
      saved: String(r.saved ?? '').slice(0, 120),
      files: (Array.isArray(r.files) ? r.files.map((f: unknown) => String(f)).slice(0, 12) : []),
      report: String(r.report ?? '').slice(0, 400),
      error: String(r.error ?? '').slice(0, 160),
    }));
  } catch {
    return [];
  }
}
