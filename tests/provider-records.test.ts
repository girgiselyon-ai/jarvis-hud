import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { providerRecords, CAPABILITY_IDS } from '../api/_lib/provider-records.ts';
import { PROVIDERS_META } from '../api/_lib/providers-meta.ts';
import { overview } from '../api/network.ts';

const today = new Date().toISOString().slice(0, 10);

test('one record per builtin company, in meta order, origin builtin', async () => {
  const db = fakeDb();
  const recs = await providerRecords(db);
  assert.equal(recs.length, 10);
  assert.deepEqual(recs.map((r) => r.id), PROVIDERS_META.map((p) => p.id));
  assert.ok(recs.every((r) => r.origin === 'builtin'));
  for (const r of recs) assert.deepEqual(Object.keys(r.capabilities).sort(), [...CAPABILITY_IDS].sort());
});

test('capability matrix: honest live/planned/not_offered states', async () => {
  const db = fakeDb();
  const recs = await providerRecords(db);
  const by = (id: string) => recs.find((r) => r.id === id)!;
  assert.equal(by('gemini').capabilities.images, 'live');
  assert.equal(by('gemini').capabilities.video, 'planned');
  assert.equal(by('openai').capabilities.video, 'planned');
  assert.equal(by('anthropic').capabilities.images, 'not_offered');
  assert.equal(by('anthropic').capabilities.search, 'not_offered');
  assert.equal(by('tavily').capabilities.search, 'live');
  assert.equal(by('tavily').capabilities.brain, 'not_offered');
  assert.equal(by('manus').capabilities.brain, 'live'); // stage C: task-based brain via Manus API v2
  assert.equal(by('pollinations').capabilities.images, 'live');
});

test('stage 4: voice is live where it is wired today (Gemini + Groq), video stays planned, browser/maps declared honestly', async () => {
  const db = fakeDb();
  const recs = await providerRecords(db);
  const by = (id: string) => recs.find((r) => r.id === id)!;
  assert.equal(by('gemini').capabilities.voice, 'live'); // tts.ts + stt.ts
  assert.equal(by('groq').capabilities.voice, 'live'); // Orpheus TTS + Whisper STT
  assert.equal(by('openai').capabilities.voice, 'live'); // live via priced approval cards (gpt-4o-mini-tts), never in the free voice chain
  assert.equal(by('openai').capabilities.video, 'planned');
  assert.equal(by('openai').capabilities.browser, 'planned'); // computer-use-preview: PLANNED, needs a stateful execution host - Elyon's call 2026-12-02
  assert.equal(by('openrouter').capabilities.voice, 'live'); // free :free TTS in the server chain + paid via priced cards
  assert.equal(by('gemini').capabilities.browser, 'live'); // URL context tool in the page-read ladder
  assert.equal(by('gemini').capabilities.maps, 'live'); // maps grounding with the monthly free counter
  assert.equal(by('anthropic').capabilities.browser, 'live'); // web_fetch tool in the page-read ladder
  assert.equal(by('cloudflare').capabilities.search, 'not_offered'); // no open-web search offering; AI Search is the separate 'sources' capability
  assert.equal(by('openai').capabilities.search, 'live'); // live via priced approval cards, PAID_ONLY keeps it out of the automatic free ladder
  assert.equal(by('cloudflare').capabilities.sources, 'live'); // AI Search: source_search over the user's own indexed sources
  assert.equal(by('anthropic').capabilities.maps, 'not_offered');
});

test('keyless pollinations is enabled with no key row; keyed builtins start keyless and disabled', async () => {
  const db = fakeDb();
  const recs = await providerRecords(db);
  const pol = recs.find((r) => r.id === 'pollinations')!;
  assert.equal(pol.enabled, true);
  assert.equal(pol.key.saved, false);
  const gem = recs.find((r) => r.id === 'gemini')!;
  assert.equal(gem.key.saved, false);
  assert.equal(gem.enabled, false);
  assert.equal(gem.dailyAlertUsd, null);
});

test('key, limits and ladder rank mirror the existing stores', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'gemini', last4: 'ab12', status: 'verified', verifyNote: 'ok' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real', monthlySpendLimitUsd: 5, dailySpendLimitUsd: 1.5 });
  await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true, monthlySpendLimitUsd: 0 });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['openai', 'gemini'] });
  const recs = await providerRecords(db);
  const gem = recs.find((r) => r.id === 'gemini')!;
  assert.deepEqual(gem.key, { saved: true, last4: 'ab12', status: 'verified', verifyNote: 'ok' });
  assert.equal(gem.enabled, true);
  assert.equal(gem.monthlyLimitUsd, 5);
  assert.equal(gem.dailyAlertUsd, 1.5);
  assert.equal(gem.ladderRank, 2);
  const oai = recs.find((r) => r.id === 'openai')!;
  assert.equal(oai.ladderRank, 1);
  assert.equal(recs.find((r) => r.id === 'groq')!.ladderRank, null);
});

test('dayUsd combines brain budget rows and media spend for today only', async () => {
  const db = fakeDb();
  await db.collection('net_budget').insertOne({ provider: 'gemini', day: today, month: today.slice(0, 7), usd: 0.5, status: 'settled' });
  await db.collection('net_budget').insertOne({ provider: 'gemini', day: today, month: today.slice(0, 7), usd: 0.25, status: 'reserved' });
  await db.collection('net_budget').insertOne({ provider: 'gemini', day: '2000-01-01', month: '2000-01', usd: 9, status: 'settled' });
  await db.collection('net_budget').insertOne({ provider: 'gemini', day: today, month: today.slice(0, 7), usd: 7, status: 'aborted' });
  await db.collection('media_jobs').insertOne({ provider: 'pollinations', spentUsd: 0.02, createdAt: today + 'T01:00:00.000Z' });
  await db.collection('media_jobs').insertOne({ provider: 'pollinations', spentUsd: 3, createdAt: '2000-01-01T01:00:00.000Z' });
  const recs = await providerRecords(db);
  assert.equal(recs.find((r) => r.id === 'gemini')!.dayUsd, 0.75);
  assert.equal(recs.find((r) => r.id === 'pollinations')!.dayUsd, 0.02);
  assert.equal(recs.find((r) => r.id === 'groq')!.dayUsd, 0);
});

test('custom registry providers join as brain-only records with local/baseUrl/model', async () => {
  const db = fakeDb();
  await db.collection('net_registry').insertOne({ _id: 'x-home', name: 'Home box', baseUrl: 'http://localhost:1234/v1', model: 'm1', local: true, createdAt: new Date().toISOString() });
  await db.collection('net_policy').insertOne({ _id: 'x-home', enabled: true, mode: 'real' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['x-home', 'groq'] });
  const recs = await providerRecords(db);
  assert.equal(recs.length, 11);
  const r = recs.find((x) => x.id === 'x-home')!;
  assert.equal(r.origin, 'registry');
  assert.equal(r.local, true);
  assert.equal(r.baseUrl, 'http://localhost:1234/v1');
  assert.equal(r.model, 'm1');
  assert.equal(r.enabled, true);
  assert.equal(r.ladderRank, 1);
  assert.equal(r.capabilities.brain, 'live');
  assert.equal(r.capabilities.images, 'not_offered');
  assert.equal(r.capabilities.search, 'not_offered');
});

test('overview() carries the records array alongside the existing fields (additive, zero behavior change)', async () => {
  const db = fakeDb();
  const ov = await overview(db);
  assert.ok(Array.isArray(ov.records), 'overview.records missing');
  assert.equal(ov.records.length, 10);
  assert.ok(Array.isArray(ov.providers));
  // Stage 1 finding: overview.providers has 9 (pollinations lives only in the media layer);
  // records is the full 10 and must cover every provider the old list serves.
  assert.equal(ov.providers.length, 9);
  const recIds = new Set(ov.records.map((r: any) => r.id));
  for (const p of ov.providers) assert.ok(recIds.has(p.id), `${p.id} served by overview but missing from records`);
  assert.ok(ov.ladder && ov.global && ov.spend);
});
