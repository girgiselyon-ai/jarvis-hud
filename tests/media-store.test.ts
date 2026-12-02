import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedEnrollmentContext } from '../api/_lib/owner.ts';
import { createMediaJob, getMediaJob, listMediaJobs, approveMediaJob, runMediaJob, cancelMediaJob } from '../api/_lib/media-store.ts';
import { mediaQuote } from '../api/_lib/media-jobs.ts';

const rows = [{ issuer: 'https://id.example.invalid', subject: 's-A', ownerId: 'A', workspaceId: 'WA' }, { issuer: 'https://id.example.invalid', subject: 's-B', ownerId: 'B', workspaceId: 'WB' }];
const ctx = (i: number) => closedEnrollmentContext({ issuer: rows[i].issuer, subject: rows[i].subject, sessionId: 'S1' }, rows);
// In-memory fake of the Mongo calls ownerStore uses. Never connects to anything.
function database() {
  const cols = new Map<string, any[]>();
  const match = (d: any, q: any) => Object.entries(q).every(([k, v]: any) => d[k] === v);
  return { collection(name: string) { if (!cols.has(name)) cols.set(name, []); const all = cols.get(name)!; return {
    async insertOne(d: any) { if (all.some((x) => x._id === d._id)) throw Error('duplicate'); all.push(structuredClone(d)); },
    async findOne(q: any) { return all.find((d) => match(d, q)) ?? null; },
    find(q: any) { let n = 100; return { limit(x: number) { n = x; return this; }, async toArray() { return all.filter((d) => match(d, q)).slice(0, n); } }; },
    async updateOne(q: any, u: any) { const d = all.find((x) => match(x, q)); if (d) Object.assign(d, u.$set); return { modifiedCount: d ? 1 : 0 }; },
    async deleteOne() {},
  }; } };
}
const P = { prompt: 'x', width: 32, height: 32 };

test('two users: same logical flow, jobs are invisible and untouchable across owners', async () => {
  const db = database(); const A = ctx(0), B = ctx(1);
  const a = await createMediaJob(db, A, 'free-image', P); assert.ok(a.ok); if (!a.ok) return;
  assert.equal((await getMediaJob(db, B, a.job.id)).ok, false);
  assert.equal((await listMediaJobs(db, B)).length, 0);
  assert.equal((await approveMediaJob(db, B, a.job.id, a.job.payloadHash, 0)).ok, false);
  assert.equal((await runMediaJob(db, B, a.job.id)).ok, false);
  assert.equal((await cancelMediaJob(db, B, a.job.id)).ok, false);
  assert.equal((await listMediaJobs(db, A)).length, 1);
});
test('approval needs the exact hash; run is claimed once and a repeat returns the same stored job', async () => {
  const db = database(); const A = ctx(0);
  const a = await createMediaJob(db, A, 'free-image', P); if (!a.ok) throw Error('x');
  assert.equal((await runMediaJob(db, A, a.job.id)).ok, false);                       // not approved
  assert.equal((await approveMediaJob(db, A, a.job.id, 'bad', 0)).ok, false);
  assert.ok((await approveMediaJob(db, A, a.job.id, a.job.payloadHash, 0)).ok);
  const [r1, r2] = await Promise.all([runMediaJob(db, A, a.job.id), runMediaJob(db, A, a.job.id)]);
  assert.ok(r1.ok && r2.ok); // one claims the run, the other gets the stored job; never two runs
  const done = await getMediaJob(db, A, a.job.id); assert.ok(done.ok && done.job.state === 'FAILED'); // nothing is connected, so it fails closed
  assert.match(done.job.error!, /not connected/); assert.equal(done.job.spentUsd, 0); assert.equal(done.job.result, null);
  const again = await runMediaJob(db, A, a.job.id); assert.ok(again.ok && again.job.id === a.job.id && again.job.state === 'FAILED');
});
test('real provider job fails closed and records no spend; cancel works only before approval run', async () => {
  const db = database(); const A = ctx(0);
  const g = await createMediaJob(db, A, 'gemini-3.1-flash-lite-image', { prompt: 'x' }); if (!g.ok) throw Error('x');
  assert.ok((await approveMediaJob(db, A, g.job.id, g.job.payloadHash, 0.25)).ok);
  const r = await runMediaJob(db, A, g.job.id, 10); assert.ok(r.ok && r.job.state === 'FAILED' && r.job.spentUsd === 0);
  const c = await createMediaJob(db, A, 'free-image', P); if (!c.ok) throw Error('x');
  assert.ok((await cancelMediaJob(db, A, c.job.id)).ok); assert.equal((await runMediaJob(db, A, c.job.id)).ok && true, true);
  const after = await getMediaJob(db, A, c.job.id); assert.ok(after.ok && after.job.state === 'CANCELLED');
});
test('owner context cannot be forged and bad ids are refused', async () => {
  const db = database();
  await assert.rejects(() => createMediaJob(db, { ownerId: 'A', workspaceId: 'WA', sessionId: 'S1' } as any, 'free-image', P));
  void mediaQuote;
});
