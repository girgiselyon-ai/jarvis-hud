/** Idempotency keys for actions with an effect. The same key is answered with the stored result instead of being
 *  run twice, so a retried request (a flaky network, a double tap, a redeploy mid-call) cannot send, post or
 *  charge twice. The key is scoped, so two different actions never share a result. */
import crypto from 'node:crypto';

type Doc = Record<string, any>;

const idOf = (scope: string, key: string): string => `${scope}:${crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 40)}`;
const iso = (ms: number): string => new Date(ms).toISOString();

export interface IdempotentRun<T> {
  replayed: boolean;
  /** True when the same key is running right now: the caller should say "already in progress" rather than run it. */
  busy: boolean;
  result?: T;
}

export async function withIdempotency<T>(
  db: any,
  opts: { scope: string; key: string; ttlMs?: number; now?: number },
  fn: () => Promise<T>,
): Promise<IdempotentRun<T>> {
  const now = opts.now ?? Date.now();
  const ttl = Math.max(1000, opts.ttlMs ?? 24 * 3600 * 1000);
  const col = db.collection('net_idem');
  const id = idOf(opts.scope, opts.key);
  const seen: Doc | null = await col.findOne({ _id: id });
  if (seen) {
    if (seen.status === 'done' && new Date(seen.expiresAt).getTime() >= now) return { replayed: true, busy: false, result: seen.result as T };
    if (seen.status === 'running' && new Date(seen.expiresAt).getTime() >= now) return { replayed: false, busy: true };
  }
  // Claim it. A finished record older than the ttl, or a run that never finished, is replaced.
  const claim = { _id: id, scope: opts.scope, status: 'running', at: iso(now), expiresAt: iso(now + ttl) };
  try {
    if (seen) await col.updateOne({ _id: id }, { $set: claim });
    else await col.insertOne(claim);
  } catch {
    return { replayed: false, busy: true };
  }
  try {
    const result = await fn();
    await col.updateOne({ _id: id }, { $set: { status: 'done', result: result as Doc, doneAt: iso(Date.now()) } });
    return { replayed: false, busy: false, result };
  } catch (e) {
    // A failed run leaves no claim, so the caller can try again with the same key.
    try {
      await col.deleteOne({ _id: id });
    } catch {
      /* the ttl will clear it */
    }
    throw e;
  }
}
