/** Spend accounting for the provider gateway.
 *
 *  Two holes the first version had, both fixed 2026-12-04:
 *  1. RACE. The check was read-spend -> compare -> insert a 'reserved' hold. Two calls running at the same
 *     time could both read the same total, both pass, and both reserve, so the monthly cap could be
 *     exceeded. The compare and the insert now run under a short lease held in Mongo itself, so only one
 *     caller decides at a time. The lease is a single document; if the process dies the lease expires and
 *     the next caller takes it.
 *  2. STALE HOLDS. A call that crashed mid-flight left its 'reserved' hold counted against the cap for
 *     ever. Holds older than HOLD_MINUTES are expired before every spend read, so a dead process cannot
 *     freeze the budget.
 *
 *  The ledger stays the same collection the rest of the app already reads (net_budget), so nothing else
 *  has to change: a hold is one row, settled rows keep counting, released/expired rows count as zero.
 */
import crypto from 'node:crypto';

type Doc = Record<string, any>;

/** A hold older than this is treated as dead. Longer than the gateway's own 30s call timeout by a wide
 *  margin, so a slow call is never expired underneath itself. */
export const HOLD_MINUTES = 15;
/** How long one caller may hold the decision lease. Short: it only covers a read plus one insert. */
export const LEASE_MS = 5000;
const LOCK_ID = 'net_budget_lock';


const monthOf = (t: number): string => new Date(t).toISOString().slice(0, 7);
const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** Cutoff below which a 'reserved' row is dead. */
export const staleCutoff = (now: number = Date.now()): string => new Date(now - HOLD_MINUTES * 60_000).toISOString();

/** Filter for the rows that count against a budget: settled rows always, holds only while they are live.
 *  Read paths use this so a hold left by a dead process stops inflating the HUD before the next sweep.
 *  A reserved row with no timestamp at all cannot be dated, so it keeps counting: over-counting blocks a
 *  call, under-counting would overspend. Every hold this code writes carries `at`. */
export const countedFilter = (now: number = Date.now()): Doc => ({ $or: [{ status: 'settled' }, { status: 'reserved', $or: [{ at: { $gte: staleCutoff(now) } }, { at: { $exists: false } }] }] });

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Turn every hold that is older than HOLD_MINUTES into an expired one, so it stops counting. */
export async function expireStaleHolds(db: any, now: number = Date.now()): Promise<number> {
  const r = await db.collection('net_budget').updateMany({ status: 'reserved', at: { $lt: staleCutoff(now) } }, { $set: { status: 'expired', usd: 0, expiredAt: new Date(now).toISOString() } });
  return Number(r?.modifiedCount ?? 0);
}

/** What this provider has committed this month (settled + live holds). */
export async function spentMonth(db: any, provider: string, now: number = Date.now()): Promise<number> {
  const rows: Doc[] = await db.collection('net_budget').find({ ...countedFilter(now), month: monthOf(now), provider }).toArray();
  return rows.reduce((a, r) => a + (Number(r.usd) || 0), 0);
}

/** What one agent has committed this month, from the same counted rows. Rows with no agentId cannot be
 *  attributed to an agent, so they are not counted for one (they still count against the provider). */
export async function spentMonthByAgent(db: any, agentId: string, now: number = Date.now()): Promise<number> {
  const key = String(agentId ?? '').trim().toLowerCase();
  if (!key) return 0;
  const rows: Doc[] = await db.collection('net_budget').find({ ...countedFilter(now), month: monthOf(now) }).toArray();
  return rows.reduce((a, r) => a + (String(r.agentId ?? '').trim().toLowerCase() === key ? Number(r.usd) || 0 : 0), 0);
}

/** Take the decision lease. Returns false when another caller holds a live lease. */
async function acquireLease(db: any, now: number): Promise<boolean> {
  const until = new Date(now + LEASE_MS).toISOString();
  try {
    await db.collection('net_budget').insertOne({ _id: LOCK_ID, until });
    return true;
  } catch {
    const cur: Doc | null = await db.collection('net_budget').findOne({ _id: LOCK_ID });
    if (cur && String(cur.until) > new Date(now).toISOString()) return false;
    await db.collection('net_budget').deleteOne({ _id: LOCK_ID });
    try {
      await db.collection('net_budget').insertOne({ _id: LOCK_ID, until });
      return true;
    } catch {
      return false;
    }
  }
}

/** `code` is the machine-readable reason a hold was refused, so a refusal at the monthly limit is never counted
 *  as a provider error anywhere downstream. */
export type ReserveResult = { ok: true; id: string; used: number } | { ok: false; reason: string; code: 'budget_exhausted' | 'budget_busy'; used: number };

/** Reserve `usd` against the provider's monthly limit, atomically. Inserts the hold only if it fits. */
export async function reserveHold(db: any, input: { provider: string; usd: number; limitUsd: number; agentId?: string; now?: number; tries?: number }): Promise<ReserveResult> {
  const now = input.now ?? Date.now();
  const usd = Number.isFinite(input.usd) ? input.usd : 0;
  const limit = Number.isFinite(input.limitUsd) ? input.limitUsd : 0;
  await expireStaleHolds(db, now);
  const tries = input.tries ?? 40;
  for (let i = 0; i < tries; i += 1) {
    const got = await acquireLease(db, now);
    if (!got) { await sleep(15 + Math.floor(Math.random() * 35)); continue; }
    try {
      const used = await spentMonth(db, input.provider, now);
      if (used + usd > limit) return { ok: false, reason: 'provider budget exceeded (monthly limit)', code: 'budget_exhausted', used };
      const id = crypto.randomUUID();
      // `agentId` is recorded when the caller knows which agent is spending, so a per-agent ceiling is
      //  measured from these records instead of guessed. Additive: rows written before it stay valid.
      await db.collection('net_budget').insertOne({ _id: id, provider: input.provider, day: dayOf(now), month: monthOf(now), usd, status: 'reserved', at: new Date(now).toISOString(), ...(input.agentId ? { agentId: String(input.agentId).slice(0, 60) } : {}) });
      return { ok: true, id, used };
    } finally {
      await db.collection('net_budget').deleteOne({ _id: LOCK_ID });
    }
  }
  return { ok: false, reason: 'budget is busy, try again', code: 'budget_busy', used: await spentMonth(db, input.provider, now) };
}

/** Close a hold: settled keeps counting, released drops to zero. */
export async function closeHold(db: any, id: string, outcome: 'settled' | 'released', now: number = Date.now()): Promise<void> {
  const set = outcome === 'settled'
    ? { status: 'settled', settledAt: new Date(now).toISOString() }
    : { status: 'released', usd: 0, releasedAt: new Date(now).toISOString() };
  await db.collection('net_budget').updateOne({ _id: id }, { $set: set });
}
