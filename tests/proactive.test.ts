// Stage 15: proactivity. The scan rides the existing scheduler door and raises
// deduped notices for failing provider keys, promises coming up, and failed tasks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { runProactiveScan } from '../api/_lib/proactive.ts';
import { classifyAudit } from '../api/_lib/notify-events.ts';

const HOUR = 60 * 60 * 1000;

test('a provider with 3+ brain fallbacks in 24h raises one deduped notice per day', async () => {
  const db = fakeDb();
  const recent = new Date(Date.now() - HOUR).toISOString();
  const old = new Date(Date.now() - 30 * HOUR).toISOString();
  // Two recent failures: under the threshold, no notice.
  await db.collection('net_audit').insertOne({ at: recent, type: 'brain_fallback', target: 'gemini', detail: 'x' });
  await db.collection('net_audit').insertOne({ at: recent, type: 'brain_fallback', target: 'gemini', detail: 'y' });
  let r = await runProactiveScan(db);
  assert.equal(r.keysFailing, 0);
  // Third recent failure: the notice fires once.
  await db.collection('net_audit').insertOne({ at: recent, type: 'brain_fallback', target: 'gemini', detail: 'z' });
  // An old failure does not count toward the window.
  await db.collection('net_audit').insertOne({ at: old, type: 'brain_fallback', target: 'gemini', detail: 'old' });
  r = await runProactiveScan(db);
  assert.equal(r.keysFailing, 1);
  // Same day, second scan: deduped, no repeat.
  r = await runProactiveScan(db);
  assert.equal(r.keysFailing, 0);
  const audits = await db.collection('net_audit').find({ type: 'proactive_key_failing' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(String(audits[0].detail), /3 times/);
});

test('an open promise due within 24h gets one upcoming notice; far or past dues get none', async () => {
  const db = fakeDb();
  const soon = new Date(Date.now() + 12 * HOUR).toISOString();
  const far = new Date(Date.now() + 48 * HOUR).toISOString();
  const past = new Date(Date.now() - HOUR).toISOString();
  await db.collection('promises').insertOne({ _id: 'p1', text: 'call the bank', status: 'open', dueAt: soon });
  await db.collection('promises').insertOne({ _id: 'p2', text: 'far thing', status: 'open', dueAt: far });
  await db.collection('promises').insertOne({ _id: 'p3', text: 'already due', status: 'open', dueAt: past });
  await db.collection('promises').insertOne({ _id: 'p4', text: 'closed one', status: 'closed', dueAt: soon });
  let r = await runProactiveScan(db);
  assert.equal(r.promisesUpcoming, 1);
  // Once per promise, not per scan.
  r = await runProactiveScan(db);
  assert.equal(r.promisesUpcoming, 0);
});

test('a recently failed task raises one notice per day; old failures stay quiet', async () => {
  const db = fakeDb();
  const recent = new Date(Date.now() - 2 * HOUR).toISOString();
  const old = new Date(Date.now() - 40 * HOUR).toISOString();
  await db.collection('tasks').insertOne({ _id: 't1', goal: 'summarize the news', status: 'failed', updatedAt: recent });
  await db.collection('tasks').insertOne({ _id: 't2', goal: 'ancient failure', status: 'failed', updatedAt: old });
  let r = await runProactiveScan(db);
  assert.equal(r.tasksFailed, 1);
  r = await runProactiveScan(db);
  assert.equal(r.tasksFailed, 0);
  const n = await db.collection('net_audit').find({ type: 'proactive_task_failed' }).toArray();
  assert.equal(n.length, 1);
  assert.match(String(n[0].detail), /summarize the news/);
});

test('every proactive audit type is classified as a notice (never silent, never skipped)', () => {
  for (const t of ['proactive_key_failing', 'proactive_promise_upcoming', 'proactive_task_failed']) {
    assert.equal(classifyAudit(t), 'notice');
  }
});
