/** OpenRouter voice stage: free :free TTS models in the server voice chain - live discovery with cache,
 *  static fallback, honest per-model errors. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openrouterFreeTts, openrouterFreeTtsModels, OR_FREE_TTS_FALLBACK } from '../api/_lib/voice.js';
import { fakeDb } from './fakedb.js';

const realFetch = globalThis.fetch;
const ENV_KEYS = ['OPENROUTER_API_KEY'] as const;
function withEnv(fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  return fn().finally(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } globalThis.fetch = realFetch; });
}
const okCatalog = () => new Response(JSON.stringify({ data: [{ id: 'fish-audio/s3-pro:free' }, { id: 'google/gemini-2.5-pro-tts' }, { id: 'heygen/heygen-voice-1-turbo:free' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
const okAudio = () => new Response(new Uint8Array(1500).fill(3), { status: 200, headers: { 'content-type': 'audio/mpeg' } });

test('free model discovery keeps only :free ids and caches them', () => withEnv(async () => {
  let catalogCalls = 0;
  globalThis.fetch = (async () => { catalogCalls++; return okCatalog(); }) as any;
  const db = fakeDb();
  const models = await openrouterFreeTtsModels(db);
  assert.deepEqual(models, ['fish-audio/s3-pro:free', 'heygen/heygen-voice-1-turbo:free']);
  const again = await openrouterFreeTtsModels(db);
  assert.deepEqual(again, models);
  assert.equal(catalogCalls, 1); // second read came from the cache
}));

test('catalog failure falls back to the grounded static free list', () => withEnv(async () => {
  globalThis.fetch = (async () => { throw new Error('down'); }) as any;
  const db = fakeDb();
  assert.deepEqual(await openrouterFreeTtsModels(db), OR_FREE_TTS_FALLBACK);
}));

test('free TTS walks the models in order, names the model that answered', () => withEnv(async () => {
  process.env.OPENROUTER_API_KEY = 'or-test';
  const calls: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    if (u.includes('/api/v1/models')) return okCatalog();
    const model = JSON.parse(init.body).model;
    calls.push(model);
    if (model === 'fish-audio/s3-pro:free') return new Response('quota', { status: 429 });
    return okAudio();
  }) as any;
  const db = fakeDb();
  const r = await openrouterFreeTts(db, 'hello there');
  assert.equal(r.ok, true);
  assert.equal(r.model, 'heygen/heygen-voice-1-turbo:free');
  assert.equal(r.bytes?.length, 1500);
  assert.deepEqual(calls, ['fish-audio/s3-pro:free', 'heygen/heygen-voice-1-turbo:free']);
}));

test('no OpenRouter key: honest error, nothing called', () => withEnv(async () => {
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await openrouterFreeTts(db, 'hello');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no OpenRouter key/);
}));

test('all free models failing reports every reason, never fake audio', () => withEnv(async () => {
  process.env.OPENROUTER_API_KEY = 'or-test';
  globalThis.fetch = (async (url: any) => {
    if (String(url).includes('/api/v1/models')) return okCatalog();
    return new Response('bad', { status: 500 });
  }) as any;
  const db = fakeDb();
  const r = await openrouterFreeTts(db, 'hello');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /fish-audio\/s3-pro:free: HTTP 500/);
  assert.match(r.error ?? '', /heygen\/heygen-voice-1-turbo:free: HTTP 500/);
  assert.equal(r.bytes, undefined);
}));
