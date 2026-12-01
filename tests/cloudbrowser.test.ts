import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { queueCommand, decideCommand } from '../api/_lib/companion.ts';
import { allowedRequest, runCloudCommand, visibleText } from '../api/_lib/cloudbrowser.ts';

test('the cloud browser only accepts the two browser commands on public https pages', async () => {
  const db: any = fakeDb();
  for (const t of ['run_command', 'file_read', 'screenshot', 'open_url', 'mouse_click']) assert.equal((await queueCommand(db, 'cloud', t, { url: 'https://example.com/', command: 'x', path: '/etc/passwd' })).ok, false, t);
  for (const u of ['https://localhost/', 'http://example.com/', 'https://10.0.0.1/', 'https://u:p@example.com/']) assert.equal((await queueCommand(db, 'cloud', 'browser_read', { url: u })).ok, false, u);
  const ok = await queueCommand(db, 'cloud', 'browser_shot', { url: 'https://example.com/a' }, 'model');
  assert.equal(ok.ok, true);
});
test('a queued cloud command waits for approval and nothing runs before it', async () => {
  const db: any = fakeDb();
  const q: any = await queueCommand(db, 'cloud', 'browser_read', { url: 'https://example.com/' });
  assert.equal((await runCloudCommand(db, q.id)).ok, false);
  assert.equal((await db.collection('dev_commands').findOne({ _id: q.id })).status, 'pending_approval');
  const c = await db.collection('dev_commands').findOne({ _id: q.id });
  assert.equal((await decideCommand(db, q.id, true, 'wrong-hash')).ok, false);
  assert.equal((await decideCommand(db, q.id, false)).ok, true);
  assert.equal((await runCloudCommand(db, q.id)).ok, false);
  assert.ok(c.hash);
});
test('a tampered approved command is canceled, not run', async () => {
  const db: any = fakeDb();
  const q: any = await queueCommand(db, 'cloud', 'browser_read', { url: 'https://example.com/' });
  const c = await db.collection('dev_commands').findOne({ _id: q.id });
  assert.equal((await decideCommand(db, q.id, true, c.hash)).ok, true);
  await db.collection('dev_commands').updateOne({ _id: q.id }, { $set: { args: { url: 'https://evil.example.net/' } } });
  assert.equal((await runCloudCommand(db, q.id)).ok, false);
  assert.equal((await db.collection('dev_commands').findOne({ _id: q.id })).status, 'canceled');
});
test('requests to private or non-https addresses are refused, page text drops scripts', async () => {
  for (const u of ['https://127.0.0.1/', 'https://localhost/x', 'http://example.com/', 'https://192.168.0.1/', 'https://[::1]/']) assert.equal(await allowedRequest(u), false, u);
  assert.equal(visibleText('<p>Hi</p><script>steal()</script><style>a{}</style><b>there</b>'), 'Hi\n there');
});
