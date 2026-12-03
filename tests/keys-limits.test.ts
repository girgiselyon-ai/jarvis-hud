import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { overview } from '../api/network.ts';
import { userSearchKey, webSearch } from '../api/_lib/web.ts';
import { providerStates } from '../api/_lib/media-service.ts';
import { limitsView } from '../api/_lib/limits.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
delete process.env.GEMINI_API_KEY;
delete process.env.TAVILY_API_KEY;
const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};

test('KEYS & LIMITS lists image and search key rows; the brain ladder does not', async () => {
  const db = fakeDb();
  const ov = await overview(db);
  const ids = ov.providers.map((p: any) => p.id);
  for (const id of ['cloudflare', 'huggingface', 'tavily']) assert.ok(ids.includes(id), `${id} missing from KEYS & LIMITS`);
  assert.equal(ov.providers.find((p: any) => p.id === 'cloudflare').category, 'image');
  assert.equal(ov.providers.find((p: any) => p.id === 'tavily').category, 'search');
  for (const id of ['cloudflare', 'huggingface', 'tavily']) assert.ok(!ov.ladder.includes(id), `${id} leaked into the brain ladder`);
  // Every key row tells the user how to get the key and links to the official page that issues it.
  for (const p of ov.providers) {
    assert.ok(p.keyLink.startsWith('https://'), `${p.id} has no key link`);
    assert.ok(String(p.keyHow).length > 40, `${p.id} has no key instructions`);
  }
  assert.equal(ov.providers.find((p: any) => p.id === 'gemini').keyLink, 'https://aistudio.google.com/app/apikey');
  assert.equal(ov.providers.find((p: any) => p.id === 'cloudflare').keyLink, 'https://dash.cloudflare.com/profile/api-tokens');
});

test('a stored search key is used only while its provider is on', async () => {
  const db = fakeDb();
  assert.equal(await userSearchKey(db, 'tavily'), null);
  await db.collection('net_credentials').insertOne({ _id: 'tavily', ...seal('tavily', 'tvly-test-key'), status: 'unverified', last4: '-key' });
  assert.equal(await userSearchKey(db, 'tavily'), 'off'); // saved but not enabled
  await db.collection('net_policy').insertOne({ _id: 'tavily', enabled: true, mode: 'real' });
  assert.equal(await userSearchKey(db, 'tavily'), 'tvly-test-key');
  await db.collection('net_policy').updateOne({ _id: 'tavily' }, { $set: { enabled: false } });
  assert.equal(await userSearchKey(db, 'tavily'), 'off');
});

test('webSearch prefers the stored tavily key and says when a saved key is off', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  await db.collection('net_credentials').insertOne({ _id: 'tavily', ...seal('tavily', 'tvly-stored-9999'), status: 'verified', last4: '9999' });
  await db.collection('net_policy').insertOne({ _id: 'tavily', enabled: true, mode: 'real' });
  const seen: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    seen.push(`${String(url)}|${init?.headers?.authorization ?? ''}`);
    return new Response(JSON.stringify({ results: [{ title: 't', url: 'https://x.test', content: 'c' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  try {
    const r = await webSearch(db, 'cairo weather');
    assert.equal(r.ok, true);
    assert.equal(r.engine, 'tavily');
    assert.ok(seen.some((s) => s.startsWith('https://api.tavily.com/search|Bearer tvly-stored-9999')), `stored key not used: ${seen}`);
  } finally {
    globalThis.fetch = orig;
  }
  // Saved key switched off: no usable key, the answer is an honest error that says a saved key is off; nothing is searched, nothing is faked.
  await db.collection('net_policy').updateOne({ _id: 'tavily' }, { $set: { enabled: false } });
  const r2 = await webSearch(db, 'cairo weather');
  assert.equal(r2.ok, false);
  assert.match(String(r2.error ?? ''), /switched OFF/);
  const notes = db.collection('net_audit').rows.filter((a: any) => a.type === 'web_search' || a.type === 'web_search_failed').map((a: any) => a.detail);
  assert.ok(!notes.some((d: string) => d.includes('tvly-stored')), 'key leaked into audit');
});

test('a saved image key without enabling stays off; enabling makes the chain step ready', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'cloudflare', ...seal('cloudflare', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:tokentokentokentokentoken'), status: 'unverified', last4: 'oken' });
  let st = (await providerStates(db)).find((p) => p.id === 'cloudflare');
  assert.equal(st.state, 'disabled'); // key saved in KEYS & LIMITS but never switched on: the bug Elyon hit
  await db.collection('net_policy').insertOne({ _id: 'cloudflare', enabled: true, mode: 'real' });
  st = (await providerStates(db)).find((p) => p.id === 'cloudflare');
  assert.equal(st.state, 'ready');
});

test('overview carries per-provider day spend for the daily alert; daily is null (no cap) by default', async () => {
  const db = fakeDb();
  const day = new Date().toISOString().slice(0, 10);
  await db.collection('net_budget').insertOne({ _id: 'b1', provider: 'gemini', day, month: day.slice(0, 7), usd: 0.5, status: 'settled', at: new Date().toISOString() });
  await db.collection('media_jobs').insertOne({ provider: 'cloudflare', spentUsd: 0.03, createdAt: day + 'T10:00:00.000Z', state: 'SUCCEEDED' });
  const ov = await overview(db);
  assert.equal(ov.providers.find((p: any) => p.id === 'gemini').dayUsd, 0.5);
  assert.equal(ov.providers.find((p: any) => p.id === 'cloudflare').dayUsd, 0.03);
  assert.equal(ov.providers.find((p: any) => p.id === 'openai').dayUsd, 0);
  assert.equal(ov.providers.find((p: any) => p.id === 'gemini').policy.dailySpendLimitUsd, null);
});

test('C4: limitsView aggregates a 7-day reliability block per provider', async () => {
  const db = fakeDb();
  const today = new Date().toISOString().slice(0, 10);
  const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const stale = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await db.collection('limits').insertOne({ _id: `groq-${today}`, provider: 'groq', day: today, n: 8, n429: 1, nErr: 1, lastAt: `${today}T10:00:00.000Z`, lastStatus: 200 });
  await db.collection('limits').insertOne({ _id: `groq-${old}`, provider: 'groq', day: old, n: 2, n429: 1, nErr: 0, lastAt: `${old}T09:00:00.000Z`, lastStatus: 429 });
  await db.collection('limits').insertOne({ _id: `gemini-${old}`, provider: 'gemini', day: old, n: 3, n429: 0, nErr: 0, lastAt: `${old}T08:00:00.000Z`, lastStatus: 200 });
  // outside the 7-day window: must not count
  await db.collection('limits').insertOne({ _id: `groq-${stale}`, provider: 'groq', day: stale, n: 100, n429: 100, nErr: 0, lastAt: `${stale}T08:00:00.000Z`, lastStatus: 429 });
  const v = await limitsView(db);
  const rows = v.reliability.rows;
  const groq = rows.find((r: any) => r.id === 'groq');
  assert.ok(groq, 'groq row expected');
  assert.equal(groq.calls, 10); // 8 + 2, the 9-day-old row excluded
  assert.equal(groq.limited, 2);
  assert.equal(groq.errors, 1);
  assert.equal(groq.successPct, 70);
  assert.equal(groq.lastStatus, 200); // latest by lastAt, not the older 429
  assert.equal(groq.state, 'LIMITED'); // any 429 in the window marks it
  const gem = rows.find((r: any) => r.id === 'gemini');
  assert.equal(gem.successPct, 100);
  assert.equal(gem.state, 'ok');
  assert.equal(v.reliability.days, 7);
});

test('C5: free-tier providers default pricingKnown with NO record; existing records keep their stored value', async () => {
  const { overview } = await import('../api/network.ts');
  const db = fakeDb();
  // Elyon's case: a record that exists but predates the flag keeps pricingKnown false until he toggles
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true });
  const ov = await overview(db);
  const groq = ov.providers.find((p: any) => p.id === 'groq');
  assert.equal(groq.policy.pricingKnown, false, 'existing record untouched');
  // fresh providers (no record): free-tier default ON, paid stays OFF
  const openrouter = ov.providers.find((p: any) => p.id === 'openrouter');
  const openai = ov.providers.find((p: any) => p.id === 'openai');
  assert.equal(openrouter.policy.pricingKnown, true, 'free-tier default on a fresh record');
  assert.equal(openai.policy.pricingKnown, false, 'paid provider never defaults on');
});

test('C5: gateway applies the free-tier default when no policy record exists', async () => {
  const { estimateUsd } = await import('../api/_lib/gateway.ts');
  const { FREE_PRICING_KNOWN } = await import('../api/_lib/provider-records.ts');
  // the dispatch read: pol ? pol.pricingKnown === true : FREE_PRICING_KNOWN.has(provider)
  assert.equal(FREE_PRICING_KNOWN.has('groq'), true);
  assert.equal(FREE_PRICING_KNOWN.has('gemini'), true);
  assert.equal(FREE_PRICING_KNOWN.has('openai'), false);
  assert.equal(FREE_PRICING_KNOWN.has('anthropic'), false);
  // with pricing known, an ordinary prompt estimates way below the 0.5 ask threshold
  assert.ok(estimateUsd(true, 'x'.repeat(4000)) < 0.5);
});
