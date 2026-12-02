/** Stage C maps capability: Gemini Google Maps grounding with the monthly free counter and hard cap. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapsSearch, mapsStatus } from '../api/_lib/web.js';
import { fakeDb } from './fakedb.js';

const realFetch = globalThis.fetch;
const ENV_KEYS = ['GEMINI_API_KEY'] as const;
function withEnv(fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  return fn().finally(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } globalThis.fetch = realFetch; });
}
const okMaps = () => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: 'Cafe Roma is 5 minutes away.' }] }, groundingMetadata: { groundingChunks: [{ maps: { title: 'Cafe Roma', uri: 'https://maps.google.com/?cid=1' } }] } }],
}), { status: 200, headers: { 'content-type': 'application/json' } });

test('maps grounding answers with text and place sources, audited with the monthly count', () => withEnv(async () => {
  process.env.GEMINI_API_KEY = 'gk-test';
  globalThis.fetch = (async () => okMaps()) as any;
  const db = fakeDb();
  const r = await mapsSearch(db, 'good coffee near tahrir square');
  assert.equal(r.ok, true);
  assert.match(r.text ?? '', /Cafe Roma/);
  assert.deepEqual(r.places, [{ title: 'Cafe Roma', uri: 'https://maps.google.com/?cid=1' }]);
  assert.match(r.engine ?? '', /Gemini maps grounding/);
  const audits = await db.collection('net_audit').find({ type: 'maps_search' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(audits[0].detail, /1\/4500/);
  const st = await mapsStatus(db);
  assert.equal(st.used, 1);
  assert.equal(st.cap, 4500);
}));

test('no Gemini key: honest error, no request spent', () => withEnv(async () => {
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await mapsSearch(db, 'pharmacies open now');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no Gemini key/);
  assert.equal((await mapsStatus(db)).used, 0);
}));

test('model failures walk the model list and report the last errors', () => withEnv(async () => {
  process.env.GEMINI_API_KEY = 'gk-test';
  globalThis.fetch = (async () => new Response('{}', { status: 500 })) as any;
  const db = fakeDb();
  const r = await mapsSearch(db, 'atm nearby');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /said 500/);
  const fails = await db.collection('net_audit').find({ type: 'maps_search_failed' }).toArray();
  assert.ok(fails.length >= 1);
}));

test('the monthly cap hard-stops before any paid use', () => withEnv(async () => {
  process.env.GEMINI_API_KEY = 'gk-test';
  let called = 0;
  globalThis.fetch = (async () => { called++; return okMaps(); }) as any;
  const db = fakeDb();
  const month = new Date().toISOString().slice(0, 7);
  await db.collection('web_conf').insertOne({ _id: `count-maps-${month}`, n: 4500 });
  const r = await mapsSearch(db, 'pizza nearby');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /paid|allowance/i);
  assert.equal(called, 0);
  const blocked = await db.collection('net_audit').find({ type: 'maps_search_blocked' }).toArray();
  assert.equal(blocked.length, 1);
}));

test('DLP-blocked queries never reach the provider', () => withEnv(async () => {
  process.env.GEMINI_API_KEY = 'gk-test';
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await mapsSearch(db, 'find cafes near sk-' + 'a'.repeat(40));
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /DLP/);
}));
