import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { curateFinishedRun } from '../api/_lib/curator.ts';
import { setLearning } from '../api/_lib/learn.ts';

const goodBrain = async () => ({ ok: true as const, text: '[{"text":"User prefers short Egyptian Arabic reports","category":"preference","importance":4}]', model: 'fake-1' });
const emptyBrain = async () => ({ ok: true as const, text: '[]', model: 'fake-1' });
const deadBrain = async () => ({ ok: false as const, error: 'no keys' });
const run = (extra: Record<string, unknown> = {}) => ({ _id: 'run-t1', status: 'done', goal: 'build a landing page', title: 'landing', report: 'Built the page with a hero and pricing.', agent: 'Developer', ...extra });

test('a finished run becomes a pending core-memory proposal, never auto-written', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run());
  const r = await curateFinishedRun(db, run(), goodBrain);
  assert.equal(r.ok, true);
  const props = await db.collection('core_proposals').find({ status: 'pending' }).toArray();
  assert.equal(props.length, 1);
  assert.equal(props[0].text, 'User prefers short Egyptian Arabic reports');
  assert.equal((await db.collection('core_memory').find({}).toArray()).length, 0, 'nothing lands in memory directly');
  const saved = await db.collection('runs').findOne({ _id: 'run-t1' });
  assert.equal(saved.curated, true);
  assert.ok((await db.collection('net_audit').find({ type: 'run_curated' }).toArray()).length >= 1);
  // once only
  const again = await curateFinishedRun(db, { ...run(), curated: true }, goodBrain);
  assert.match(again.note, /already curated/);
  assert.equal((await db.collection('core_proposals').find({}).toArray()).length, 1);
});

test('curator respects the learning switch and skips non-finished runs', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run());
  await setLearning(db, false);
  const r = await curateFinishedRun(db, run(), goodBrain);
  assert.match(r.note, /paused/);
  assert.equal((await db.collection('core_proposals').find({}).toArray()).length, 0);
  const r2 = await curateFinishedRun(db, run({ status: 'running', report: undefined }), goodBrain);
  assert.match(r2.note, /not a finished/);
  // both marks still set: the tick never retries them forever
  const saved = await db.collection('runs').findOne({ _id: 'run-t1' });
  assert.equal(saved.curated, true);
});

test('no durable fact, dead brain, DLP-withheld report and duplicates are handled quietly', async () => {
  const db = fakeDb();
  let r = await curateFinishedRun(db, run(), emptyBrain);
  assert.match(r.note, /nothing durable/);
  r = await curateFinishedRun(db, run({ _id: 'run-t2' }), deadBrain);
  assert.match(r.note, /no brain/);
  r = await curateFinishedRun(db, run({ _id: 'run-t3', report: '[report withheld by DLP: api key]' }), goodBrain);
  assert.match(r.note, /withheld/);
  assert.equal((await db.collection('core_proposals').find({}).toArray()).length, 0);
  // duplicate of an existing memory entry is not proposed again
  await db.collection('core_memory').insertOne({ _id: 'cm-1', text: 'User prefers short Egyptian Arabic reports' });
  r = await curateFinishedRun(db, run({ _id: 'run-t4' }), goodBrain);
  assert.match(r.note, /0 memory proposal/);
  assert.equal((await db.collection('core_proposals').find({}).toArray()).length, 0);
});

test('daily cap stops curation and marks the run so it is not retried', async () => {
  const db = fakeDb();
  const day = new Date().toISOString().slice(0, 10);
  await db.collection('runs').insertOne(run());
  await db.collection('web_conf').insertOne({ _id: `count-curate-${day}`, n: 15 });
  const r = await curateFinishedRun(db, run(), goodBrain);
  assert.match(r.note, /cap/);
  assert.equal((await db.collection('core_proposals').find({}).toArray()).length, 0);
  assert.equal((await db.collection('runs').findOne({ _id: 'run-t1' })).curated, true);
});
