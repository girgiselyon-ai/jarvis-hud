/** Named resource locks with an expiry. Two runs that must not overlap (a token refresh, a file write, a job)
 *  take the same name; the second one is told the resource is busy instead of racing. A lock left behind by a
 *  process that died expires on its own, so nothing is stuck for ever. */
import crypto from 'node:crypto';

type Doc = Record<string, any>;

const iso = (ms: number): string => new Date(ms).toISOString();

export interface LockHandle {
  name: string;
  owner: string;
  release: () => Promise<void>;
}

/** Take the lock, or null when someone else holds a live one. A stale lock (expiresAt in the past) is taken over. */
export async function acquireLock(db: any, name: string, ttlMs = 60000, now: number = Date.now()): Promise<LockHandle | null> {
  const owner = crypto.randomUUID();
  const col = db.collection('net_locks');
  const doc = { _id: String(name), owner, at: iso(now), expiresAt: iso(now + Math.max(1000, ttlMs)) };
  try {
    await col.insertOne(doc);
  } catch {
    const took = await col.updateOne({ _id: String(name), expiresAt: { $lt: iso(now) } }, { $set: { owner, at: doc.at, expiresAt: doc.expiresAt } });
    if (!took || !took.modifiedCount) return null;
  }
  return {
    name: String(name),
    owner,
    release: async () => {
      try {
        await col.deleteOne({ _id: String(name), owner });
      } catch {
        /* the expiry will clear it */
      }
    },
  };
}

/** Run `fn` while holding the lock. Never leaves the lock behind, even when `fn` throws. */
export async function withLock<T>(db: any, name: string, ttlMs: number, fn: (h: LockHandle) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: 'busy' }> {
  const h = await acquireLock(db, name, ttlMs);
  if (!h) return { ok: false, reason: 'busy' };
  try {
    return { ok: true, value: await fn(h) };
  } finally {
    await h.release();
  }
}
