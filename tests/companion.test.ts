import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { authDevice, createPairCode, decideCommand, pairDevice, pollCommands, queueCommand, reportResult, revokeDevice, validateCommand } from '../api/_lib/companion.ts';

const setup = async () => {
  const db = fakeDb();
  const { code } = await createPairCode(db);
  const p = await pairDevice(db, code, 'Test PC');
  assert.ok(p.ok);
  const dev = await authDevice(db, (p as any).token);
  assert.ok(dev);
  return { db, dev: dev!, token: (p as any).token as string, code };
};

test('only whitelisted commands with valid args are accepted', () => {
  assert.equal(validateCommand('ping', {}).ok, true);
  assert.equal(validateCommand('shell', { cmd: 'rm -rf /' }).ok, false);
  assert.equal(validateCommand('open_url', { url: 'http://example.com' }).ok, false);
  assert.equal(validateCommand('open_url', { url: 'https://user:pw@example.com' }).ok, false);
  assert.equal(validateCommand('open_url', { url: 'https://example.com/a' }).ok, true);
  assert.equal(validateCommand('notify', { text: '' }).ok, false);
  assert.equal(validateCommand('notify', { text: 'x'.repeat(200) }).ok, false);
  assert.equal(validateCommand('notify', { text: 'key sk-abcdefghijklmnopqrstuvwx' }).ok, false);
});

test('pairing code is single use, wrong codes are refused and logged', async () => {
  const db = fakeDb();
  const { code } = await createPairCode(db);
  assert.equal((await pairDevice(db, 'WRONGCODE', 'x')).ok, false);
  assert.ok((await pairDevice(db, code, 'PC')).ok);
  assert.equal((await pairDevice(db, code, 'PC2')).ok, false);
  assert.ok((await db.collection('net_audit').find({ type: 'device_pair_failed' }).toArray()).length >= 2);
});

test('expired pairing code is refused and repeated misses lock pairing', async () => {
  const db = fakeDb();
  const { code } = await createPairCode(db);
  const row = (await db.collection('dev_pairing').find({}).toArray())[0];
  await db.collection('dev_pairing').updateOne({ _id: row._id }, { $set: { expiresAt: new Date(Date.now() - 1000).toISOString() } });
  assert.equal((await pairDevice(db, code, 'x')).ok, false);
  for (let i = 0; i < 10; i++) await pairDevice(db, 'NOPE' + i, 'x');
  const fresh = await createPairCode(db);
  const r = await pairDevice(db, fresh.code, 'x');
  assert.equal(r.ok, false);
  assert.match((r as any).error, /too many/);
});

test('a command is never delivered before approval, and only once after it', async () => {
  const { db, dev } = await setup();
  const q = await queueCommand(db, dev._id, 'ping', {});
  assert.ok(q.ok);
  assert.deepEqual(await pollCommands(db, dev), []);
  assert.ok((await decideCommand(db, (q as any).id, true)).ok);
  const got = await pollCommands(db, dev);
  assert.equal(got.length, 1);
  assert.equal(got[0].type, 'ping');
  assert.deepEqual(await pollCommands(db, dev), []);
  assert.equal(await reportResult(db, dev, (q as any).id, true, { pong: true }), true);
  assert.equal(await reportResult(db, dev, (q as any).id, true, 'again'), false);
});

test('rejected and expired approvals never run', async () => {
  const { db, dev } = await setup();
  const a = (await queueCommand(db, dev._id, 'ping', {})) as any;
  await decideCommand(db, a.id, false);
  assert.deepEqual(await pollCommands(db, dev), []);
  const b = (await queueCommand(db, dev._id, 'system_info', {})) as any;
  await decideCommand(db, b.id, true);
  await db.collection('dev_commands').updateOne({ _id: b.id }, { $set: { approvedUntil: new Date(Date.now() - 1000).toISOString() } });
  assert.deepEqual(await pollCommands(db, dev), []);
  assert.equal((await db.collection('dev_commands').findOne({ _id: b.id })).status, 'expired');
});

test('revoking a device cancels its commands and kills its token', async () => {
  const { db, dev, token } = await setup();
  const q = (await queueCommand(db, dev._id, 'ping', {})) as any;
  await decideCommand(db, q.id, true);
  assert.ok(await revokeDevice(db, dev._id));
  assert.equal(await authDevice(db, token), null);
  assert.equal((await db.collection('dev_commands').findOne({ _id: q.id })).status, 'canceled');
  assert.equal((await queueCommand(db, dev._id, 'ping', {})).ok, false);
});

test('a device cannot report on another device\'s command', async () => {
  const { db, dev } = await setup();
  const c2 = await createPairCode(db);
  const p2: any = await pairDevice(db, c2.code, 'Other');
  const other = await authDevice(db, p2.token);
  const q = (await queueCommand(db, dev._id, 'ping', {})) as any;
  await decideCommand(db, q.id, true);
  await pollCommands(db, dev);
  assert.equal(await reportResult(db, other!, q.id, true, 'x'), false);
});
