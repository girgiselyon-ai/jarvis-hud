import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { providersWith } from '../api/_lib/provider-records.ts';
import { BRAINS, BRAIN_IDS, ladderFor, planBrain } from '../api/_lib/brain.ts';
import { searchLadder } from '../api/_lib/web.ts';
import { overview } from '../api/network.ts';

const sorted = (a: readonly string[]) => [...a].sort();

test('stage 3: the selectable brain set derives from the matrix (brain-live) plus Manus', () => {
  assert.deepEqual(sorted(BRAIN_IDS), sorted([...new Set([...providersWith('brain'), 'manus'])]));
  // Same set as the legacy BRAINS list today; a matrix edit is now the reviewed way to change it.
  assert.deepEqual(sorted(BRAIN_IDS), sorted(BRAINS));
  assert.ok(providersWith('brain').includes('manus')); // stage C: Manus brain is wired (task-based, honest labeling)
});

test('stage 3: search ladder derives from the matrix and keeps the saved order first', async () => {
  const db = fakeDb();
  assert.deepEqual(await searchLadder(db), providersWith('search').filter((p) => p !== 'openai')); // OpenAI search is live but PAID_ONLY: approval-gated per call, never in the free ladder
  await db.collection('net_policy').insertOne({ _id: 'search_ladder', order: ['tavily', 'gemini'] });
  assert.deepEqual(await searchLadder(db), ['tavily', 'gemini']);
});

test('openai search is matrix-live but never joins the automatic search ladder, even via a saved order', async () => {
  assert.ok(providersWith('search').includes('openai'));
  const db = fakeDb();
  assert.ok(!(await searchLadder(db)).includes('openai'));
  await db.collection('net_policy').insertOne({ _id: 'search_ladder', order: ['openai', 'tavily'] });
  assert.deepEqual(await searchLadder(db), ['tavily', 'gemini']);
});

test('stage 3: a custom provider auto-joins ORDER at the end (display and effective ladder) without a save', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'groq'] });
  await db.collection('net_registry').insertOne({ _id: 'x-home', name: 'Home box', baseUrl: 'http://localhost:1234/v1', model: 'm1', local: true, createdAt: new Date().toISOString() });
  // Effective chat ladder
  assert.deepEqual(await ladderFor(db, 'openai'), ['gemini', 'groq', 'x-home']);
  // Displayed ORDER in overview
  const ov = await overview(db);
  assert.deepEqual(ov.ladder, ['gemini', 'groq', 'x-home']);
  // It respects the user's saved position once saved
  await db.collection('net_policy').updateOne({ _id: 'ladder' }, { $set: { order: ['x-home', 'gemini'] } });
  assert.deepEqual(await ladderFor(db, 'openai'), ['x-home', 'gemini']);
  assert.deepEqual((await overview(db)).ladder, ['x-home', 'gemini']);
});

test('stage 3: main brain comes from enabled providers - disabled selection falls to the first enabled in ORDER', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: false, mode: 'real' });
  await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['openai', 'groq'] });
  const plan = await planBrain(db);
  assert.equal(plan.brain, 'openai');
  assert.equal(plan.kind, 'groq'); // enabled but keyless: honest Groq fallback
  // Audit records the switch honestly
  const rows = await db.collection('net_audit').find({ type: 'brain_fallback', target: 'gemini' }).toArray();
  assert.equal(rows.length, 1);
  assert.match(rows[0].detail, /disabled/);
});

test('stage 3: enabled selection stays the main brain; nothing enabled falls back to Groq as before', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true });
  const p1 = await planBrain(db);
  assert.equal(p1.brain, 'gemini');
  assert.equal(p1.kind, 'groq'); // enabled but keyless: honest Groq fallback

  const db2 = fakeDb();
  await db2.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true });
  await db2.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db2.collection('net_policy').insertOne({ _id: 'gemini', enabled: false, mode: 'real' });
  await db2.collection('net_policy').insertOne({ _id: 'ladder', order: ['openai'] }); // openai not enabled
  const p2 = await planBrain(db2);
  assert.equal(p2.kind, 'groq');
  assert.match((p2 as any).fallback ?? '', /provider disabled/);
});

test('stage 3: an enabled custom provider can become the main brain via the ladder auto-join', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: false, mode: 'real' });
  await db.collection('net_registry').insertOne({ _id: 'x-box', name: 'Box', baseUrl: 'https://box.example.com/v1', model: 'm1', createdAt: new Date().toISOString() });
  await db.collection('net_policy').insertOne({ _id: 'x-box', enabled: true });
  const plan = await planBrain(db);
  assert.equal(plan.brain, 'x-box');
  assert.equal(plan.kind, 'groq'); // enabled but keyless: honest Groq fallback
});
