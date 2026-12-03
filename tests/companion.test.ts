import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { deleteArtifact, listArtifacts, saveArtifact, canon, payloadHash, WHITELIST, authDevice, createPairCode, decideCommand, pairDevice, pollCommands, queueCommand, reportResult, revokeDevice, setDeviceAllow, validateCommand } from '../api/_lib/companion.ts';

const approve = async (db: any, id: string) => decideCommand(db, id, true, (await db.collection('dev_commands').findOne({ _id: id })).hash);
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
  assert.ok((await approve(db, (q as any).id)).ok);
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
  await approve(db, b.id);
  await db.collection('dev_commands').updateOne({ _id: b.id }, { $set: { approvedUntil: new Date(Date.now() - 1000).toISOString() } });
  assert.deepEqual(await pollCommands(db, dev), []);
  assert.equal((await db.collection('dev_commands').findOne({ _id: b.id })).status, 'expired');
});

test('revoking a device cancels its commands and kills its token', async () => {
  const { db, dev, token } = await setup();
  const q = (await queueCommand(db, dev._id, 'ping', {})) as any;
  await approve(db, q.id);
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
  await approve(db, q.id);
  await pollCommands(db, dev);
  assert.equal(await reportResult(db, other!, q.id, true, 'x'), false);
});

test('approval without the exact payload hash is refused', async () => {
  const { db, dev } = await setup();
  const q = (await queueCommand(db, dev._id, 'run_command', { command: 'echo hi' })) as any;
  assert.equal((await decideCommand(db, q.id, true)).ok, false);
  assert.equal((await decideCommand(db, q.id, true, 'deadbeef')).ok, false);
  assert.deepEqual(await pollCommands(db, dev), []);
});

test('a payload edited after approval is never delivered', async () => {
  const { db, dev } = await setup();
  const q = (await queueCommand(db, dev._id, 'run_command', { command: 'echo hi' })) as any;
  await approve(db, q.id);
  await db.collection('dev_commands').updateOne({ _id: q.id }, { $set: { args: { command: 'rm -rf /' } } });
  assert.deepEqual(await pollCommands(db, dev), []);
  assert.equal((await db.collection('dev_commands').findOne({ _id: q.id })).status, 'canceled');
});

test('delivered command carries the approved hash the device can recompute', async () => {
  const { db, dev } = await setup();
  const q = (await queueCommand(db, dev._id, 'file_write', { path: '/tmp/a.txt', content: 'hi' })) as any;
  await approve(db, q.id);
  const [c] = await pollCommands(db, dev);
  assert.equal(c.hash, payloadHash(c.id, dev._id, c.type, c.args));
  assert.equal(canon({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
});

test('new command types validate their payloads', () => {
  assert.equal(validateCommand('run_command', { command: 'ls -la' }).ok, true);
  assert.equal(validateCommand('run_command', { command: '' }).ok, false);
  assert.equal(validateCommand('run_command', { command: 'echo gsk_abcdefghijklmnopqrstuvwxyz123456' }).ok, false);
  assert.equal(validateCommand('file_read', { path: 'relative/x' }).ok, false);
  assert.equal(validateCommand('file_read', { path: '/etc/hosts' }).ok, true);
  assert.equal(validateCommand('file_read', { path: 'C:\\Users\\a.txt' }).ok, true);
  assert.equal(validateCommand('file_write', { path: '/tmp/x', content: 'x'.repeat(9000) }).ok, false);
  assert.equal(validateCommand('file_write', { path: '/tmp/x', content: 'password: hunter2hunter2' }).ok, false);
  assert.equal(validateCommand('open_app', { app: 'notepad; calc' }).ok, false);
  assert.equal(validateCommand('open_app', { app: 'Notepad' }).ok, true);
  assert.equal(validateCommand('input_key', { key: 'ctrl+c' }).ok, true);
  assert.equal(validateCommand('input_key', { key: 'ctrl+;rm' }).ok, false);
  assert.equal(validateCommand('mouse_click', { x: 10, y: 20 }).ok, true);
  assert.equal(validateCommand('mouse_click', { x: -1, y: 20 }).ok, false);
  assert.equal(validateCommand('screenshot', {}).ok, true);
  assert.equal(validateCommand('constructor', {}).ok, false);
  assert.equal(validateCommand('__proto__', {}).ok, false);
  assert.ok(WHITELIST.run_command.risk === 'high');
});

test('model proposals are capped and flagged, and device output is DLP-checked and truncated', async () => {
  const { db, dev } = await setup();
  for (let i = 0; i < 3; i++) assert.ok((await queueCommand(db, dev._id, 'ping', {}, 'model')).ok);
  assert.equal((await queueCommand(db, dev._id, 'ping', {}, 'model')).ok, false);
  assert.ok((await queueCommand(db, dev._id, 'ping', {}, 'user')).ok);
  const q = (await queueCommand(db, dev._id, 'run_command', { command: 'cat x' })) as any;
  await approve(db, q.id);
  await pollCommands(db, dev);
  await reportResult(db, dev, q.id, true, 'token ghp_abcdefghijklmnopqrstuvwxyz1234 here');
  const row = await db.collection('dev_commands').findOne({ _id: q.id });
  assert.match(row.result, /withheld by DLP/);
  const q2 = (await queueCommand(db, dev._id, 'run_command', { command: 'cat y' })) as any;
  await approve(db, q2.id);
  await pollCommands(db, dev);
  await reportResult(db, dev, q2.id, true, 'a'.repeat(5000));
  assert.equal((await db.collection('dev_commands').findOne({ _id: q2.id })).result.length, 2000);
});

test('artifacts: only inert types, size and DLP limits, listing hides data, delete works', async () => {
  const db = fakeDb();
  assert.equal((await saveArtifact(db, { name: 'x.html', mime: 'text/html', data: '<script>1</script>' })).ok, false);
  assert.equal((await saveArtifact(db, { name: 'x.svg', mime: 'image/svg+xml', data: 'PHN2Zz4=' })).ok, false);
  assert.equal((await saveArtifact(db, { name: 'p.png', mime: 'image/png', data: 'not base64!!' })).ok, false);
  assert.equal((await saveArtifact(db, { name: 'big.txt', mime: 'text/plain', data: 'a'.repeat(800000) })).ok, false);
  assert.equal((await saveArtifact(db, { name: 'k.txt', mime: 'text/plain', data: 'key ghp_abcdefghijklmnopqrstuvwxyz1234' })).ok, false);
  const ok: any = await saveArtifact(db, { name: 'note.txt', mime: 'text/plain', data: 'hello' });
  assert.ok(ok.ok);
  const list = await listArtifacts(db);
  assert.equal(list.length, 1);
  assert.equal((list[0] as any).data, undefined);
  assert.ok(await deleteArtifact(db, ok.id));
  assert.equal((await listArtifacts(db)).length, 0);
});

test('file_write_binary: images JARVIS created only, exact extension, base64 and size cap', () => {
  const b64 = Buffer.from('png-bytes').toString('base64');
  assert.equal(validateCommand('file_write_binary', { path: '/tmp/a.png', contentBase64: b64, mime: 'image/png' }).ok, true);
  assert.equal(validateCommand('file_write_binary', { path: 'rel/a.png', contentBase64: b64, mime: 'image/png' }).ok, false);
  assert.equal(validateCommand('file_write_binary', { path: '/tmp/a.jpg', contentBase64: b64, mime: 'image/png' }).ok, false);
  assert.equal(validateCommand('file_write_binary', { path: '/tmp/a.png', contentBase64: b64, mime: 'text/plain' }).ok, false);
  assert.equal(validateCommand('file_write_binary', { path: '/tmp/a.png', contentBase64: 'not base64!!', mime: 'image/png' }).ok, false);
  assert.equal(validateCommand('file_write_binary', { path: '/tmp/a.png', contentBase64: 'A'.repeat(900001), mime: 'image/png' }).ok, false);
});

test('per-device whitelist: off types are refused and audited, on types queue, reset restores default', async () => {
  const { db, dev } = await setup();
  // default: everything allowed
  assert.ok((await queueCommand(db, dev._id, 'ping', {})).ok);
  // restrict to ping + file_read only
  const r = await setDeviceAllow(db, dev._id, ['ping', 'file_read']);
  assert.ok(r.ok);
  assert.deepEqual((await db.collection('dev_devices').findOne({ _id: dev._id })).allow, ['ping', 'file_read']);
  // a switched-off type never reaches the queue and the refusal is audited
  const blocked = await queueCommand(db, dev._id, 'run_command', { command: 'echo hi' });
  assert.equal(blocked.ok, false);
  assert.match((blocked as any).error, /switched off/);
  assert.equal((await db.collection('dev_commands').find({ type: 'run_command' }).toArray()).length, 0);
  assert.ok((await db.collection('net_audit').find({ type: 'device_command_blocked' }).toArray()).length >= 1);
  // a switched-on type still queues
  assert.ok((await queueCommand(db, dev._id, 'ping', {})).ok);
  assert.ok((await queueCommand(db, dev._id, 'file_read', { path: '/tmp/a.txt' })).ok);
  // reset to default
  assert.ok((await setDeviceAllow(db, dev._id, null)).ok);
  assert.equal((await db.collection('dev_devices').findOne({ _id: dev._id })).allow, undefined);
  assert.ok((await queueCommand(db, dev._id, 'run_command', { command: 'echo hi' })).ok);
});

test('per-device whitelist: validation and audit of the change itself', async () => {
  const { db, dev } = await setup();
  assert.equal((await setDeviceAllow(db, dev._id, ['ping', 'shell'])).ok, false);
  assert.equal((await setDeviceAllow(db, dev._id, 'ping')).ok, false);
  assert.equal((await setDeviceAllow(db, 'no-such-device', ['ping'])).ok, false);
  // an empty list is a real state: everything off
  assert.ok((await setDeviceAllow(db, dev._id, [])).ok);
  assert.equal((await queueCommand(db, dev._id, 'ping', {})).ok, false);
  assert.ok((await db.collection('net_audit').find({ type: 'device_allow_updated' }).toArray()).length >= 1);
  // revoked devices cannot be reconfigured
  await revokeDevice(db, dev._id);
  assert.equal((await setDeviceAllow(db, dev._id, ['ping'])).ok, false);
});
