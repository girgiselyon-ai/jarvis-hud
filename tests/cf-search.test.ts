/** Stage C sources capability: Cloudflare AI Search ("search your sources") over the user's own indexed
 *  instance, with the monthly free counter and hard cap. Never labeled open-web search. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfSourceSearch, cfSourceStatus } from '../api/_lib/web.js';
import { fakeDb } from './fakedb.js';

const realFetch = globalThis.fetch;
const ENV_KEYS = ['CLOUDFLARE_API_TOKEN'] as const;
function withEnv(fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  return fn().finally(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } globalThis.fetch = realFetch; });
}
const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90:cf-test-token_0123456789';
const okList = () => new Response(JSON.stringify({ success: true, result: [{ id: 'my-sources' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
const okSearch = () => new Response(JSON.stringify({
  success: true,
  result: { object: 'vector_store.search_results.page', search_query: 'q', data: [{ file_id: 'f1', filename: 'guide.pdf', score: 0.91, content: [{ type: 'text', text: 'The guide says hello.' }] }], has_more: false },
}), { status: 200, headers: { 'content-type': 'application/json' } });
const mockCf = (calls: string[]) => (async (url: any) => {
  const u = String(url);
  calls.push(u);
  if (u.endsWith('/instances')) return okList();
  return okSearch();
}) as any;

test('source search answers from the user instance with named sources, audited with the monthly count', () => withEnv(async () => {
  process.env.CLOUDFLARE_API_TOKEN = KEY;
  const calls: string[] = [];
  globalThis.fetch = mockCf(calls);
  const db = fakeDb();
  const r = await cfSourceSearch(db, 'what does the guide say');
  assert.equal(r.ok, true);
  assert.match(r.text ?? '', /guide\.pdf/);
  assert.match(r.text ?? '', /The guide says hello/);
  assert.deepEqual(r.sources, [{ name: 'guide.pdf', score: 0.91 }]);
  assert.match(r.engine ?? '', /YOUR indexed sources/);
  assert.match(r.engine ?? '', /not open-web search/);
  assert.equal(calls.length, 2); // instance discovery, then the search
  const conf = await db.collection('web_conf').findOne({ _id: 'cf-search' });
  assert.equal(conf?.instance, 'my-sources'); // discovered instance is remembered
  const audits = await db.collection('net_audit').find({ type: 'cf_search' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(audits[0].detail, /1\/950/);
  const st = await cfSourceStatus(db);
  assert.equal(st.used, 1);
  assert.equal(st.cap, 950);
}));

test('no Cloudflare key: honest error, no request spent', () => withEnv(async () => {
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await cfSourceSearch(db, 'anything');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no Cloudflare key/);
  assert.equal((await cfSourceStatus(db)).used, 0);
}));

test('no AI Search instance on the account: honest setup instructions, no fake answer', () => withEnv(async () => {
  process.env.CLOUDFLARE_API_TOKEN = KEY;
  globalThis.fetch = (async () => new Response(JSON.stringify({ success: true, result: [] }), { status: 200, headers: { 'content-type': 'application/json' } })) as any;
  const db = fakeDb();
  const r = await cfSourceSearch(db, 'anything');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no AI Search instance/);
  assert.match(r.error ?? '', /dashboard/);
}));

test('the monthly cap hard-stops before any paid use', () => withEnv(async () => {
  process.env.CLOUDFLARE_API_TOKEN = KEY;
  let called = 0;
  globalThis.fetch = (async () => { called++; return okSearch(); }) as any;
  const db = fakeDb();
  const month = new Date().toISOString().slice(0, 7);
  await db.collection('web_conf').insertOne({ _id: `count-cfsearch-${month}`, n: 950 });
  const r = await cfSourceSearch(db, 'anything');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /paid|allowance/i);
  assert.equal(called, 0);
  const blocked = await db.collection('net_audit').find({ type: 'cf_search_blocked' }).toArray();
  assert.equal(blocked.length, 1);
}));

test('DLP-blocked queries never reach the provider', () => withEnv(async () => {
  process.env.CLOUDFLARE_API_TOKEN = KEY;
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await cfSourceSearch(db, 'read my notes about sk-' + 'a'.repeat(40));
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /DLP/);
}));
