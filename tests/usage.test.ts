import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { parseReportedUsage, recordUsage, usageQuery } from '../api/_lib/usage.ts';
import { dispatch } from '../api/_lib/gateway.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};

test('parseReportedUsage reads openai and anthropic shapes and refuses silence', () => {
  assert.deepEqual(parseReportedUsage('openai', { usage: { prompt_tokens: 10, completion_tokens: 4 } }), { tokensIn: 10, tokensOut: 4, costUsd: null });
  assert.deepEqual(parseReportedUsage('anthropic', { usage: { input_tokens: 7, output_tokens: 3 } }), { tokensIn: 7, tokensOut: 3, costUsd: null });
  // A reported cost (e.g. OpenRouter usage.cost) is kept.
  assert.deepEqual(parseReportedUsage('openai', { usage: { prompt_tokens: 5, completion_tokens: 2, cost: 0.0012 } }), { tokensIn: 5, tokensOut: 2, costUsd: 0.0012 });
  // No usage object, or one without token counts, means the provider reported nothing: no row may be built.
  assert.equal(parseReportedUsage('openai', {}), null);
  assert.equal(parseReportedUsage('openai', { usage: {} }), null);
  assert.equal(parseReportedUsage('openai', { usage: { total_tokens: 9 } }), null);
});

test('recordUsage keeps only reported numbers and usageQuery filters by period', async () => {
  const db = fakeDb();
  await recordUsage(db, { provider: 'openai', account: 'your OpenAI key ••9999', feature: 'CHAT', model: 'gpt-4o-mini', reported: { tokensIn: 100, tokensOut: 20, costUsd: null } });
  const rows = await usageQuery(db, Date.now() - 60_000, Date.now() + 60_000);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].tokensIn, 100);
  assert.equal(rows[0].costReported, false);
  assert.equal(rows[0].costUsd, null);
  assert.equal(rows[0].project, 'general');
  // A window in the past contains nothing.
  assert.equal((await usageQuery(db, Date.parse('2026-01-01'), Date.parse('2026-01-02'))).length, 0);
});

async function setupReal(pol: Record<string, any> = {}) {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false }, approvalThresholdUsd: 0.5, paidExecutionRequiresApproval: false });
  await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true, mode: 'real', maxSensitivityAllowed: 'internal', privacyPolicyAccepted: true, pricingKnown: true, allowedModels: [], monthlySpendLimitUsd: 5, ...pol });
  await db.collection('net_credentials').insertOne({ _id: 'openai', ...seal('openai', 'sk-test-FAKEFAKE9999'), status: 'unverified', last4: '9999' });
  return db;
}
const stubFetch = (body: any) => {
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })) as any;
  return () => { globalThis.fetch = orig; };
};

test('a real dispatch records only the provider-reported usage, with the account it came from', async () => {
  const db = await setupReal();
  const restore = stubFetch({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 12, completion_tokens: 1 } });
  try {
    const r = await dispatch(db, { provider: 'openai', sensitivity: 'internal', prompt: 'hello' });
    assert.equal(r.status, 'ok');
    const rows = await usageQuery(db, Date.now() - 60_000, Date.now() + 60_000);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].provider, 'openai');
    assert.match(rows[0].account, /OpenAI key ••9999/);
    assert.equal(rows[0].feature, 'CHAT');
    assert.equal(rows[0].tokensIn, 12);
    assert.equal(rows[0].tokensOut, 1);
    assert.equal(rows[0].costReported, false); // no cost in the response: nothing is made up
  } finally { restore(); }
});

test('a provider that reports no usage leaves no metered row', async () => {
  const db = await setupReal();
  const restore = stubFetch({ choices: [{ message: { content: 'OK' } }] });
  try {
    const r = await dispatch(db, { provider: 'openai', sensitivity: 'internal', prompt: 'hello' });
    assert.equal(r.status, 'ok');
    assert.equal((await usageQuery(db, 0, Date.now() + 60_000)).length, 0);
  } finally { restore(); }
});

test('stage 8: a legacy mock-mode row dispatches as real and is metered normally', async () => {
  const db = await setupReal({ mode: 'mock' }); // legacy value, treated as real
  const restore = stubFetch({ choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 2, completion_tokens: 1 } });
  try {
    const r = await dispatch(db, { provider: 'openai', sensitivity: 'internal', prompt: 'hello' });
    assert.equal(r.status, 'ok');
    assert.equal((await usageQuery(db, 0, Date.now() + 60_000)).length, 1);
  } finally { restore(); }
});
