import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { dispatch, dlp, decideApproval, fingerprint } from '../api/_lib/gateway.ts';
import { planBrain } from '../api/_lib/brain.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};
async function setup(over: Record<string, any> = {}, pol: Record<string, any> = {}, withCred = true) {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false }, globalDailyLimitUsd: 1, globalMonthlyLimitUsd: 10, approvalThresholdUsd: 0.5, paidExecutionRequiresApproval: true, ...over });
  await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true, mode: 'real', maxSensitivityAllowed: 'internal', privacyPolicyAccepted: true, pricingKnown: true, allowedModels: [], dailySpendLimitUsd: 1, monthlySpendLimitUsd: 5, ...pol });
  if (withCred) await db.collection('net_credentials').insertOne({ _id: 'openai', ...seal('openai', 'sk-test-FAKEFAKE9999'), status: 'unverified', last4: '9999' });
  return db;
}
const req = (o: Record<string, any> = {}) => ({ provider: 'openai', sensitivity: 'internal', prompt: 'hello', ...o });
const audits = (db: any) => db.collection('net_audit').rows.map((r: any) => r.type);

test('DLP blocks keys, db urls, credential assignments and Luhn cards, not random numbers', () => {
  assert.equal(dlp('use sk-abcdefghijklmnopqrstuv1234').clean, false);
  assert.equal(dlp('mongodb+srv://u:pw@host/db').clean, false);
  assert.equal(dlp('password: hunter22').clean, false);
  assert.equal(dlp('card 4242 4242 4242 4242').clean, false);
  assert.equal(dlp('order 1234 5678 9012 3456').clean, true);
  assert.equal(dlp('just a normal sentence').clean, true);
});

test('policy engine denies in order and audits every denial', async () => {
  let db = await setup({ killSwitch: { active: true } });
  assert.match((await dispatch(db, req())).reason, /kill switch/);
  db = await setup({ networkEnabled: false });
  assert.match((await dispatch(db, req())).reason, /network disabled/);
  db = await setup({}, { enabled: false });
  assert.match((await dispatch(db, req())).reason, /provider disabled/);
  db = await setup({}, {}, false);
  assert.match((await dispatch(db, req())).reason, /no credential/);
  db = await setup({}, { privacyPolicyAccepted: false });
  assert.match((await dispatch(db, req())).reason, /privacy/);
  db = await setup({}, { allowedModels: ['a'] });
  assert.match((await dispatch(db, req({ model: 'b' }))).reason, /model not allowed/);
  db = await setup();
  assert.match((await dispatch(db, req({ sensitivity: 'confidential' }))).reason, /sensitivity/);
  assert.match((await dispatch(db, req({ prompt: 'key sk-abcdefghijklmnopqrstuv1234' }))).reason, /DLP/);
  assert.deepEqual(new Set(audits(db)), new Set(['dispatch_denied']));
});

test('stage 8: mock mode is gone - a keyless provider is denied honestly, never simulated', async () => {
  const db = await setup({}, {}, false);
  const r = await dispatch(db, req());
  assert.equal(r.status, 'denied');
  assert.match(r.reason, /no credential/);
  // A legacy stored mode: 'mock' is treated as real mode: still denied without a key, never a fake reply.
  const db2 = await setup({}, { mode: 'mock' }, false);
  const r2 = await dispatch(db2, req());
  assert.equal(r2.status, 'denied');
  assert.match(r2.reason, /no credential/);
  assert.ok(!db2.collection('net_audit').rows.some((a: any) => a.type === 'dispatch_mock'));
});

test('approvals are bound to the exact request, single use and expiring', async () => {
  const db = await setup({}, { pricingKnown: false });
  const a = await dispatch(db, req());
  assert.equal(a.status, 'approval_required');
  assert.equal(a.fingerprint, fingerprint('openai', 'gpt-4o-mini', 'internal', 'hello', a.estUsd));
  assert.equal((await dispatch(db, req({ approvalId: a.approvalId }))).status, 'approval_required');
  assert.equal((await decideApproval(db, a.approvalId, 'wrong', true)).ok, false);
  assert.equal((await decideApproval(db, a.approvalId, a.fingerprint, true)).ok, true);
  assert.equal((await dispatch(db, req({ prompt: 'changed', approvalId: a.approvalId }))).status, 'approval_required');
  const rec = db.collection('net_approvals').rows.find((r: any) => r._id === a.approvalId);
  rec.expiresAt = new Date(Date.now() - 1000).toISOString();
  assert.equal((await dispatch(db, req({ approvalId: a.approvalId }))).status, 'approval_required');
  const b = await dispatch(db, req());
  await decideApproval(db, b.approvalId, b.fingerprint, false);
  assert.equal((await dispatch(db, req({ approvalId: b.approvalId }))).status, 'approval_required');
});

test('an approval dies when the amount it was shown with changes', async () => {
  // threshold 0 so every amount needs an approval, which isolates the amount itself.
  const db = await setup({ approvalThresholdUsd: 0 }, { pricingKnown: false });
  const a = await dispatch(db, req());
  assert.equal(a.status, 'approval_required');
  assert.equal((await decideApproval(db, a.approvalId, a.fingerprint, true)).ok, true);
  // The provider's price becomes known, so the same request now costs a different amount.
  await db.collection('net_policy').updateOne({ _id: 'openai' }, { $set: { pricingKnown: true } });
  const after = await dispatch(db, req({ approvalId: a.approvalId }));
  assert.equal(after.status, 'approval_required', 'a cheaper or dearer call needs a fresh approval');
  assert.notEqual(after.fingerprint, a.fingerprint);
});

test('an approval only counts when the owner decided it', async () => {
  const db = await setup({}, { pricingKnown: false });
  const a = await dispatch(db, req());
  assert.equal((await decideApproval(db, a.approvalId, a.fingerprint, true, 'gateway')).ok, true);
  assert.equal((await dispatch(db, req({ approvalId: a.approvalId }))).status, 'approval_required');
  const b = await dispatch(db, req());
  await decideApproval(db, b.approvalId, b.fingerprint, true);
  const ok = await dispatch(db, req({ approvalId: b.approvalId }));
  assert.notEqual(ok.status, 'approval_required');
  const rec = db.collection('net_approvals').rows.find((r: any) => r._id === b.approvalId);
  assert.equal(rec.decidedBy, 'owner');
  assert.equal(rec.requestedBy, 'gateway');
});

test('budget: reserve then release on failure; provider monthly is the hard stop, daily never blocks, the global monthly is a hard stop', async () => {
  const db = await setup({}, { pricingKnown: true, monthlySpendLimitUsd: 0.001 });
  assert.match((await dispatch(db, req())).reason, /provider budget.*monthly/);
  // a tiny daily number used to block; now it is an alert threshold only, provider and global alike
  const db2 = await setup({ globalDailyLimitUsd: 0.000001 }, { pricingKnown: true, dailySpendLimitUsd: 0.000001 });
  const orig0 = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }] }), { status: 200 })) as any;
  try {
    const r0 = await dispatch(db2, req());
    assert.equal(r0.status, 'ok');
  } finally {
    globalThis.fetch = orig0;
  }
  // The global MONTHLY cap is now a hard stop over every provider (Elyon, 2026-12-05). It used to be stored
  // and never enforced; this assertion is the one that changed with that decision.
  const db2b = await setup({ globalMonthlyLimitUsd: 0.000001 }, { pricingKnown: true });
  assert.match((await dispatch(db2b, req())).reason, /global monthly cap is used up/);
  // A call that is not PROVABLY zero-cost cannot skip the global monthly cap, whatever its estimate.
  // gemini sits in FREE_PRICING_KNOWN and is billed on every call, so membership there is not a zero-cost
  // test: this is the case where a sub-cent reply used to walk past an exhausted cap.
  const dbg = await setup({ globalMonthlyLimitUsd: 0.06 });
  await dbg.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, maxSensitivityAllowed: 'internal', privacyPolicyAccepted: true, pricingKnown: true, allowedModels: [], monthlySpendLimitUsd: 5 });
  await dbg.collection('net_credentials').insertOne({ _id: 'gemini', ...seal('gemini', 'g-test-key'), status: 'verified', last4: '0001' });
  await dbg.collection('net_budget').insertOne({ provider: 'openai', usd: 0.058, status: 'settled', month: new Date().toISOString().slice(0, 7), at: new Date().toISOString() });
  // 8,000 characters estimates at $0.006: under a cent, and still over what is left of the cap.
  assert.match(String((await dispatch(dbg, req({ provider: 'gemini', prompt: 'x'.repeat(8000) }))).reason), /global monthly cap is used up/);
  const db3 = await setup({ approvalThresholdUsd: 5 }, { pricingKnown: true });
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{}', { status: 401 })) as any;
  try {
    const r = await dispatch(db3, req());
    assert.equal(r.status, 'failed');
    const rows = db3.collection('net_budget').rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'released');
    assert.equal(rows[0].usd, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('real call settles the reservation and returns the provider text', async () => {
  const db = await setup({ approvalThresholdUsd: 5 }, { pricingKnown: true });
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_u: any, init: any) => {
    assert.match(init.headers.Authorization, /^Bearer sk-test-FAKEFAKE9999$/);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'hi there' } }] }), { status: 200 });
  }) as any;
  try {
    const r = await dispatch(db, req());
    assert.equal(r.status, 'ok');
    assert.equal(r.text, 'hi there');
    assert.equal(db.collection('net_budget').rows[0].status, 'settled');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('kill switch flipped during a call aborts it and releases the reservation', async () => {
  const db = await setup({ approvalThresholdUsd: 5 }, { pricingKnown: true });
  const origFetch = globalThis.fetch;
  globalThis.fetch = ((_u: any, init: any) =>
    new Promise((_res, rej) => {
      setTimeout(() => (db.collection('net_policy').rows[0].killSwitch = { active: true }), 100);
      init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    })) as any;
  try {
    const r = await dispatch(db, req());
    assert.equal(r.status, 'aborted');
    assert.equal(db.collection('net_budget').rows[0].status, 'released');
    assert.ok(audits(db).includes('dispatch_aborted'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('brain selection: stored selection drives the plan; real plans and logged fallbacks', async () => {
  const db = await setup({}, {}, true);
  assert.equal((await planBrain(db)).kind, 'groq');
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'openai' });
  assert.equal((await planBrain(db)).kind, 'real');
  db.collection('net_policy').rows[0].killSwitch = { active: true };
  let p: any = await planBrain(db);
  assert.equal(p.kind, 'groq');
  assert.match(p.fallback, /kill switch/);
  db.collection('net_policy').rows[0].killSwitch = { active: false };
  db.collection('net_credentials').rows = [];
  p = await planBrain(db);
  assert.match(p.fallback, /no key/);
  assert.ok(audits(db).filter((t: string) => t === 'brain_fallback').length >= 2);
});

test('a dispatch that names its agent records that agent id on the budget row', async () => {
  const db = await setup();
  await db.collection('agent_limits').insertOne({ _id: 'developer', riskCeiling: 'R4', runBudgetUsd: 1, monthlyBudgetUsd: 5 });
  // The provider call itself cannot reach the network here; the budget hold is written before it runs.
  await dispatch(db, req({ agentId: 'developer' })).catch(() => ({}));
  const rows = db.collection('net_budget').rows;
  assert.ok(rows.length >= 1, 'a hold was reserved');
  assert.equal(rows[0].agentId, 'developer');
});

test('an attributed call that would cross the agent monthly ceiling is refused before it runs', async () => {
  const db = await setup();
  // Default monthly ceiling is $0, so any priced call attributed to the agent is over it.
  const r = await dispatch(db, req({ agentId: 'developer' }));
  assert.equal(r.status, 'denied');
  assert.equal(r.code, 'agent_budget_month');
  assert.match(r.reason, /monthly ceiling/);
  assert.equal(db.collection('net_budget').rows.length, 0);
  assert.ok(audits(db).includes('dispatch_denied'));
});
