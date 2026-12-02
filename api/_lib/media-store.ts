// Step 2 (local, not wired to any route): media jobs stored per owner in the existing Mongo database, in the owner-scoped
// collection v2_jobs. Every read and write goes through ownerStore, so one user can never see or change another user's job.
// Not exposed over HTTP until the identity gate passes. Prices and connection rules come from media-jobs.ts.
import { ownerStore, type OwnerContext } from './owner.js';
import { newStore, propose, approve, dispatch, cancel, type Job, type Params } from './media-jobs.js';

type Doc = Record<string, any>;
const toDoc = (j: Job): Doc => { const { id, ownerId, ...rest } = j; void id; void ownerId; return { ...rest, estimateUsd: Number.isNaN(rest.estimateUsd) ? null : rest.estimateUsd, kind_: 'media' }; };
const fromDoc = (ctx: OwnerContext, id: string, d: Doc): Job => ({ id, ownerId: ctx.ownerId, capabilityId: d.capabilityId, kind: d.kind, state: d.state, params: d.params, payloadHash: d.payloadHash, estimateUsd: d.estimateUsd === null ? NaN : d.estimateUsd, ceilingUsd: d.ceilingUsd, approved: d.approved, spentUsd: d.spentUsd, providerJobId: d.providerJobId, result: d.result, error: d.error, createdAt: d.createdAt });
export type Out = { ok: true; job: Job } | { ok: false; error: string };

export async function createMediaJob(db: any, ctx: OwnerContext, capabilityId: string, p: Params): Promise<Out> {
  const tmp = newStore(); const r = propose(tmp, ctx.ownerId, capabilityId, p);
  if (!r.ok) return r;
  await ownerStore(db, ctx, 'jobs').insert(r.job.id, toDoc(r.job));
  return r;
}
export async function getMediaJob(db: any, ctx: OwnerContext, id: string): Promise<Out> {
  const d = await ownerStore(db, ctx, 'jobs').get(id);
  return d ? { ok: true, job: fromDoc(ctx, id, d) } : { ok: false, error: 'Job not found.' };
}
export async function listMediaJobs(db: any, ctx: OwnerContext, limit = 20): Promise<Job[]> {
  const rows = await ownerStore(db, ctx, 'jobs').list(limit);
  return rows.map((d: Doc) => fromDoc(ctx, String(d.resourceId), d));
}
export async function approveMediaJob(db: any, ctx: OwnerContext, id: string, hash: string, ceilingUsd: number): Promise<Out> {
  const cur = await getMediaJob(db, ctx, id); if (!cur.ok) return cur;
  const st = newStore(); st.jobs.set(id, cur.job);
  const r = approve(st, ctx.ownerId, id, hash, ceilingUsd); if (!r.ok) return r;
  const won = await ownerStore(db, ctx, 'jobs').patchIf(id, { state: 'WAITING_APPROVAL', approved: false }, { approved: true, ceilingUsd });
  return won ? r : { ok: false, error: 'Job changed while approving. Nothing was run.' };
}
/** Atomic claim: only one caller moves WAITING_APPROVAL to RUNNING. Another call returns the stored job and never runs the provider again. */
export async function runMediaJob(db: any, ctx: OwnerContext, id: string, dailyCapUsd = 0): Promise<Out> {
  const os = ownerStore(db, ctx, 'jobs');
  const cur = await getMediaJob(db, ctx, id); if (!cur.ok) return cur;
  if (cur.job.state !== 'WAITING_APPROVAL') return cur;
  if (!cur.job.approved) return { ok: false, error: 'Not approved.' };
  const won = await os.patchIf(id, { state: 'WAITING_APPROVAL', approved: true }, { state: 'RUNNING' });
  if (!won) return getMediaJob(db, ctx, id);
  const st = newStore(dailyCapUsd); st.jobs.set(id, { ...cur.job });
  const d = await dispatch(st, ctx.ownerId, id);
  if (!d.ok) { await os.patch(id, { state: 'UNKNOWN', error: d.error }); return d; }
  await os.patch(id, toDoc(d.job));
  return d;
}
export async function cancelMediaJob(db: any, ctx: OwnerContext, id: string): Promise<Out> {
  const cur = await getMediaJob(db, ctx, id); if (!cur.ok) return cur;
  const st = newStore(); st.jobs.set(id, cur.job);
  const r = cancel(st, ctx.ownerId, id); if (!r.ok) return r;
  const won = await ownerStore(db, ctx, 'jobs').patchIf(id, { state: 'WAITING_APPROVAL' }, { state: 'CANCELLED' });
  return won ? r : { ok: false, error: 'Job changed while cancelling.' };
}
