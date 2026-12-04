import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { claimApproval, createPendingApproval, decideApprovalRecord, readApproval } from '../api/_lib/data/approvals.js';

const T0 = Date.parse('2026-12-04T10:00:00.000Z');
const mk = (db: any) => createPendingApproval(db, { fingerprint: 'fp1', provider: 'openai', model: 'gpt', sensitivity: 'internal', estUsd: 0.3 }, T0);

test('a created approval is pending, asked for by the gateway, and expires in ten minutes', async () => {
  const db = fakeDb() as any;
  const id = await mk(db);
  const row = await readApproval(db, id);
  assert.equal(row?.status, 'pending');
  assert.equal(row?.requestedBy, 'gateway');
  assert.equal(row?.expiresAt, new Date(T0 + 10 * 60000).toISOString());
  assert.equal(row?.decidedBy, undefined);
});

test('only the owner decision makes it approved, and it can be claimed exactly once', async () => {
  const db = fakeDb() as any;
  const id = await mk(db);
  assert.equal(await claimApproval(db, id), false, 'a pending approval cannot be claimed');
  await decideApprovalRecord(db, id, true);
  const row = await readApproval(db, id);
  assert.equal(row?.status, 'approved');
  assert.equal(row?.decidedBy, 'owner');
  assert.equal(await claimApproval(db, id), true, 'the first claim wins');
  assert.equal(await claimApproval(db, id), false, 'a second call cannot use the same approval');
});

test('a rejection is recorded and can never be claimed', async () => {
  const db = fakeDb() as any;
  const id = await mk(db);
  await decideApprovalRecord(db, id, false);
  assert.equal((await readApproval(db, id))?.status, 'rejected');
  assert.equal(await claimApproval(db, id), false);
});

test('a broken row is still returned and the problem is audited once', async () => {
  const db = fakeDb() as any;
  await db.collection('net_approvals').insertOne({ _id: 'bad', status: 'maybe', requestedBy: 'gateway' });
  const row = await readApproval(db, 'bad');
  assert.equal(row?._id, 'bad');
  await readApproval(db, 'bad');
  const audits = (await db.collection('net_audit').find({}).toArray()) as Array<Record<string, any>>;
  assert.equal(audits.filter((a) => a.type === 'approval_contract').length, 1, 'warned once, not on every read');
});

test('a missing approval is null', async () => {
  const db = fakeDb() as any;
  assert.equal(await readApproval(db, 'nope'), null);
});
