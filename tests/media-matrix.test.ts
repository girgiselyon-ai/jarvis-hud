import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { providersWith } from '../api/_lib/provider-records.ts';
import { MEDIA_PROVIDER_IDS, DEFAULT_CHAIN, MEDIA_PROVIDERS, mediaChain, mediaChainSave, mediaOption } from '../api/_lib/media-service.ts';

const sorted = (a: readonly string[]) => [...a].sort();

test('stage 2: the image provider set is derived from the capability matrix', () => {
  // The matrix is the one source: MEDIA_PROVIDER_IDS must equal providersWith('images') exactly.
  assert.deepEqual(sorted(MEDIA_PROVIDER_IDS), sorted(providersWith('images')));
  // Pin today's expected set so a matrix edit is a deliberate, reviewed act.
  assert.deepEqual(sorted(providersWith('images')), ['cloudflare', 'gemini', 'huggingface', 'openai', 'openrouter', 'pollinations']);
  // Search and brains derive from the same matrix.
  assert.deepEqual(providersWith('search'), ['gemini', 'openai', 'tavily']); // openai is live but PAID_ONLY: searchLadder excludes it (brain-matrix.test pins that)
  assert.ok(providersWith('brain').includes('gemini') && providersWith('brain').includes('manus')); // manus brain wired in stage C (task-based)
});

test('stage 2: default chain and provider metadata cover exactly the derived set', () => {
  assert.deepEqual(sorted(DEFAULT_CHAIN), sorted(MEDIA_PROVIDER_IDS));
  assert.deepEqual(sorted(MEDIA_PROVIDERS.map((p) => p.id)), sorted(MEDIA_PROVIDER_IDS));
  // Pin today's default order (free first, paid after) so a rank edit in the records is a deliberate, reviewed act.
  assert.deepEqual(DEFAULT_CHAIN, ['cloudflare', 'pollinations', 'huggingface', 'openrouter', 'gemini', 'openai']);
  // Names come from PROVIDERS_META, not a second copy.
  assert.equal(MEDIA_PROVIDERS.find((p) => p.id === 'gemini')?.name, 'Google Gemini');
  assert.equal(MEDIA_PROVIDERS.find((p) => p.id === 'pollinations')?.noKey, true);
  assert.equal(MEDIA_PROVIDERS.find((p) => p.id === 'cloudflare')?.startsOn, true);
});

test('image chain behavior is unchanged: default order, permutation accepted, incomplete order rejected', async () => {
  const db = fakeDb();
  assert.deepEqual(await mediaChain(db), DEFAULT_CHAIN);
  const bad = await mediaChainSave(db, ['cloudflare', 'gemini']);
  assert.equal(bad.ok, false);
  const dup = await mediaChainSave(db, ['cloudflare', 'cloudflare', 'pollinations', 'huggingface', 'gemini']);
  assert.equal(dup.ok, false);
  const rev = [...DEFAULT_CHAIN].reverse();
  const good = await mediaChainSave(db, rev);
  assert.equal(good.ok, true);
  assert.deepEqual(await mediaChain(db), rev);
  const unknown = await mediaChainSave(db, ['cloudflare', 'pollinations', 'huggingface', 'gemini', 'evil']);
  assert.equal(unknown.ok, false);
});

test('media options still accept only image providers from the matrix-derived set', async () => {
  const db = fakeDb();
  assert.equal((await mediaOption(db, 'evil', true)).ok, false);
  assert.equal((await mediaOption(db, 'tavily', true)).ok, false); // search-live, not images
  for (const id of MEDIA_PROVIDER_IDS) assert.equal((await mediaOption(db, id, true)).ok, true, id);
  const off = await mediaOption(db, 'huggingface', false);
  assert.equal(off.ok, true);
  if (off.ok) assert.equal(off.options['huggingface'], false);
});
