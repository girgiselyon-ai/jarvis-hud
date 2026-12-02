import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { searchLadder } from '../api/_lib/web.ts';
import { BRAINS, geminiModels, geminiSearchModels, providerModels } from '../api/_lib/brain.ts';
import { overview } from '../api/network.ts';

test('search ladder keeps the user order and drops unknown ids', async () => {
  const db = fakeDb();
  assert.deepEqual(await searchLadder(db), ['gemini', 'tavily']);
  await db.collection('net_policy').insertOne({ _id: 'search_ladder', order: ['tavily', 'evil', 'gemini', 'tavily'] });
  assert.deepEqual(await searchLadder(db), ['tavily', 'gemini']);
});

test('Gemini model lists: sane defaults, env override wins', () => {
  const old = process.env.GEMINI_MODELS;
  delete process.env.GEMINI_MODELS; delete process.env.GEMINI_MODEL;
  assert.ok(geminiModels().length >= 3);
  assert.ok(geminiSearchModels().length >= 3);
  process.env.GEMINI_MODELS = 'a-1, b-2';
  assert.deepEqual(geminiModels(), ['a-1', 'b-2']);
  if (old === undefined) delete process.env.GEMINI_MODELS; else process.env.GEMINI_MODELS = old;
});

test('every chat brain has default models; manus intentionally has none (agent service, falls back)', () => {
  for (const b of BRAINS) {
    if (b === 'manus') assert.equal(providerModels(b).length, 0);
    else assert.ok(providerModels(b).length >= 1, `${b} has no default model`);
  }
});

test('overview carries custom registry providers with registry and local flags', async () => {
  const db = fakeDb();
  await db.collection('net_registry').insertOne({ _id: 'x-home', name: 'Home box', baseUrl: 'http://localhost:1234/v1', model: 'm1', local: true, createdAt: new Date().toISOString() });
  const ov = await overview(db);
  const r = ov.providers.find((p: any) => p.id === 'x-home');
  assert.ok(r, 'registry provider missing from overview');
  assert.equal(r.registry, true);
  assert.equal(r.local, true);
  assert.equal(r.state, 'disabled'); // local with no key needed, off until enabled
  // Stage 3: a custom provider auto-joins ORDER at the end on its own; builtins still wait for a saved order.
  assert.deepEqual(ov.ladder, ['x-home']);
  // after the user saves an order that includes it, it is kept in its saved place
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'x-home'] });
  const ov2 = await overview(db);
  assert.deepEqual(ov2.ladder.slice(0, 2), ['gemini', 'x-home']);
});
