import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { smokeRun } from '../api/_lib/smoke.ts';
import { verifyKey } from '../api/network.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
// No server env keys in this file: the env-based live checks must skip, so only saved-key probes call fetch.
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.API_KEY;
delete process.env.TAVILY_API_KEY;
delete process.env.GITHUB_PR_TOKEN;

const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};

// Only the listed URLs may be called; anything else throws, which proves the smoke test made no unexpected network call.
const stubFetch = (routes: Record<string, { status?: number; body?: any } | ((url: string, init: any) => { status?: number; body?: any })>) => {
  const seen: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    seen.push(`${init?.method ?? 'GET'} ${u}`);
    const hit = Object.entries(routes).find(([k]) => u.startsWith(k));
    if (!hit) throw new Error(`unexpected network call: ${u}`);
    const r = typeof hit[1] === 'function' ? hit[1](u, init) : hit[1];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return { seen, restore: () => { globalThis.fetch = orig; } };
};

const check = (r: any, id: string) => r.checks.find((c: any) => c.id === id);

test('smoke probes a saved groq key with the free /models endpoint and reports it green', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'groq', ...seal('groq', 'gsk_test_key'), status: 'verified', last4: '_key' });
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true, mode: 'real' });
  const f = stubFetch({ 'https://api.groq.com/openai/v1/models': {} });
  try {
    const r = await smokeRun(db);
    const c = check(r, 'key-groq');
    assert.equal(c.status, 'green', `expected green, got ${c.status}: ${c.detail}`);
    assert.match(c.detail, /saved key verified/);
    assert.ok(f.seen.some((s) => s === 'GET https://api.groq.com/openai/v1/models'), `probe URL missing: ${f.seen}`);
    // No paid generation endpoint was touched.
    assert.ok(!f.seen.some((s) => s.includes('chat/completions') || s.includes('generateContent')), `paid endpoint called: ${f.seen}`);
  } finally { f.restore(); }
});

test('a rejected saved key is reported red, never green', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'groq', ...seal('groq', 'gsk_bad_key'), status: 'verified', last4: '_key' });
  const f = stubFetch({ 'https://api.groq.com/openai/v1/models': { status: 401 } });
  try {
    const r = await smokeRun(db);
    const c = check(r, 'key-groq');
    assert.equal(c.status, 'red');
    assert.match(c.detail, /saved key rejected/);
  } finally { f.restore(); }
});

test('a local custom provider is skipped as browser-only and never probed from the cloud', async () => {
  const db = fakeDb();
  await db.collection('net_registry').insertOne({ _id: 'mylocal', name: 'My Local Box', baseUrl: 'http://localhost:1234/v1', model: 'm', local: true, createdAt: new Date().toISOString() });
  await db.collection('net_credentials').insertOne({ _id: 'mylocal', ...seal('mylocal', 'sk-local'), status: 'unverified', last4: 'ocal' });
  const f = stubFetch({});
  try {
    const r = await smokeRun(db);
    const c = check(r, 'key-mylocal');
    assert.equal(c.status, 'skipped');
    assert.match(c.detail, /browser only/);
    assert.deepEqual(f.seen, [], `local provider was probed: ${f.seen}`);
  } finally { f.restore(); }
});

test('manus has a free probe now (task.list), so its key is probed not skipped', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'manus', ...seal('manus', 'manus-key'), status: 'unverified', last4: '-key' });
  const f = stubFetch({ 'https://api.manus.ai/v2/task.list': { body: { ok: true, tasks: [] } } });
  try {
    const r = await smokeRun(db);
    const c = check(r, 'key-manus');
    assert.equal(c.status, 'green');
    assert.ok(f.seen.some((u) => u.includes('api.manus.ai')));
  } finally { f.restore(); }
});

test('a legacy mock-mode row carries no tag, and a disabled policy is named on the key row', async () => {
  const db = fakeDb();
  await db.collection('net_credentials').insertOne({ _id: 'groq', ...seal('groq', 'gsk_test_key'), status: 'verified', last4: '_key' });
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true, mode: 'mock' }); // legacy value, ignored since stage 8
  const f = stubFetch({ 'https://api.groq.com/openai/v1/models': {} });
  try {
    const r = await smokeRun(db);
    assert.ok(!/MOCK/.test(check(r, 'key-groq').label));
  } finally { f.restore(); }
  const db2 = fakeDb();
  await db2.collection('net_credentials').insertOne({ _id: 'groq', ...seal('groq', 'gsk_test_key'), status: 'verified', last4: '_key' });
  await db2.collection('net_policy').insertOne({ _id: 'groq', enabled: false, mode: 'real' });
  const f2 = stubFetch({ 'https://api.groq.com/openai/v1/models': {} });
  try {
    const r2 = await smokeRun(db2);
    assert.match(check(r2, 'key-groq').label, /\(off\)/);
  } finally { f2.restore(); }
});

test('verifyKey keeps its per-provider shapes: cloudflare two-step, tavily POST, registry baseUrl', async () => {
  // cloudflare: malformed saved value fails before any network call.
  assert.equal((await verifyKey('cloudflare', 'not-a-pair')).status, 'failed');
  // cloudflare: valid token, wrong account id.
  const f = stubFetch({
    'https://api.cloudflare.com/client/v4/user/tokens/verify': {},
    'https://api.cloudflare.com/client/v4/accounts/': { status: 403 },
  });
  try {
    const v = await verifyKey('cloudflare', 'a'.repeat(32) + ':tok');
    assert.equal(v.status, 'failed');
    assert.match(v.note ?? '', /account id/);
  } finally { f.restore(); }
  // tavily probe is a tiny POST, not a GET.
  const f2 = stubFetch({
    'https://api.tavily.com/search': (u, init) => { assert.equal(init.method, 'POST'); return {}; },
  });
  try { assert.equal((await verifyKey('tavily', 'tvly-x')).status, 'verified'); } finally { f2.restore(); }
  // registry provider probes its own baseUrl.
  const f3 = stubFetch({ 'https://my.host/v1/models': {} });
  try {
    const v = await verifyKey('custom1', 'sk-x', { _id: 'custom1', name: 'Custom', baseUrl: 'https://my.host/v1/', model: 'm' });
    assert.equal(v.status, 'verified');
    assert.deepEqual(f3.seen, ['GET https://my.host/v1/models']);
  } finally { f3.restore(); }
  // unknown provider without a registry row has no probe.
  assert.equal((await verifyKey('unknown-thing', 'x')).status, 'unverified');
});
