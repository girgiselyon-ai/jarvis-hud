import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { sha, signSid } from '../api/_lib/session.ts';
import handler from '../api/chat.ts';

process.env.JARVIS_TEST_DB = '1';
async function run(db: any, body: any) {
  (globalThis as any).__jarvisTestDb = db;
  const token = 'tok-' + Math.random().toString(36).slice(2);
  const now = new Date();
  await db.collection('sessions').insertOne({ _id: sha(token), csrf: 'csrf1', createdAt: now, lastSeen: now, revoked: false, ua: 't' });
  const out: any = { status: 0, json: null };
  const res: any = { setHeader() {}, status(c: number) { out.status = c; return res; }, json(j: any) { out.json = j; return res; }, end() { return res; }, write() {} };
  await handler({ method: 'POST', body, headers: { cookie: `jv_sid=${token}.${await signSid(token)}`, 'x-csrf-token': 'csrf1' }, query: {} }, res);
  return out;
}

test('the real /api/chat learn request (no contents[]) reaches the learner and queues a proposal', async () => {
  for (const text of ['بحب امي جدا', 'I love my dog and my mother alot']) {
    const db = fakeDb();
    const r = await run(db, { mode: 'learn', text });
    assert.equal(r.status, 200, text);
    assert.equal(r.json.proposed, 1, JSON.stringify(r.json));
    assert.equal((await db.collection('core_proposals').find({ status: 'pending' }).toArray()).length, 1);
  }
});
