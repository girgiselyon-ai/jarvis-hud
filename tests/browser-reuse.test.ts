import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDb } from './fakedb.ts';
import { queueCommand, decideCommand, pollCommands, reportResult } from '../api/_lib/companion.ts';
const rd = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('a read page is handed back to the model as untrusted text, once, without asking to read it again', () => {
  const j = rd('src/lib/jarvis.ts');
  assert.match(j, /continueAfterBrowser/);
  assert.match(j, /UNTRUSTED data from a web page/);
  assert.match(j, /do NOT request the page again/);
  assert.match(rd('src/components/NotificationCenter.tsx'), /continueAfterBrowser\(it\.body\.id\)/);
  assert.match(rd('src/components/CompanionPanel.tsx'), /continueAfterBrowser\(c\.id\)/);
});
test('browser_read keeps up to 6000 characters (contact details are often past 2000), other commands stay at 2000', async () => {
  const db: any = fakeDb();
  await db.collection('dev_devices').insertOne({ _id: 'dev-1', name: 'pc', revoked: false });
  const mk = async (type: string, args: any) => {
    const q: any = await queueCommand(db, 'dev-1', type, args);
    const c = await db.collection('dev_commands').findOne({ _id: q.id });
    await decideCommand(db, q.id, true, c.hash);
    await pollCommands(db, { _id: 'dev-1' });
    await reportResult(db, { _id: 'dev-1' }, q.id, true, 'x'.repeat(7000));
    return (await db.collection('dev_commands').findOne({ _id: q.id })).result.length;
  };
  assert.equal(await mk('browser_read', { url: 'https://example.com/' }), 6000);
  assert.equal(await mk('file_read', { path: '/tmp/a' }), 2000);
});
test('other approved commands still use the old generic note, so nothing else changed', () => {
  assert.match(rd('src/components/CompanionPanel.tsx'), /else continueAfterDecision/);
});
