// Stage 9: the multi-brain orchestrator. Task-type classification, strength-first chain order, the
// gateway-guarded call, the skip-on-approval rule, and a full runner step that a saved-key brain answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { runTaskType, orchestratorChain, callOrchestrated } from '../api/_lib/orchestrator.ts';
import { runStart, runStep } from '../api/_lib/runner.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.API_KEY;
delete process.env.TAVILY_API_KEY;

const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};

const stubFetch = (routes: Record<string, { status?: number; body?: any } | ((url: string, init: any) => { status?: number; body?: any })>) => {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    const hit = Object.entries(routes).find(([k]) => u.startsWith(k));
    if (!hit) throw new Error(`unexpected network call: ${u}`);
    const r = typeof hit[1] === 'function' ? hit[1](u, init) : hit[1];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return { restore: () => { globalThis.fetch = orig; } };
};

const seedNetwork = async (db: any, anthropicPol: Record<string, any>) => {
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'anthropic', 'manus', 'openrouter'] });
  await db.collection('net_policy').insertOne({ _id: 'anthropic', enabled: true, privacyPolicyAccepted: true, monthlySpendLimitUsd: 100, ...anthropicPol });
};

test('runTaskType: build is code, goals classify by wording, default is analysis', () => {
  assert.equal(runTaskType('build', 'anything'), 'code');
  assert.equal(runTaskType('research', 'write an essay about mars'), 'writing');
  assert.equal(runTaskType('research', 'debug this function'), 'code');
  assert.equal(runTaskType('research', 'compare electric cars'), 'analysis');
});

test('orchestratorChain: strength-matched first, the rest in the user ORDER exactly (groq stays where placed), manus never', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'anthropic', 'manus', 'openrouter'] });
  const chain = await orchestratorChain(db, 'writing');
  // ORDER is [groq (selected), gemini, anthropic, openrouter]; anthropic is the only writing-strong one, so it leads,
  // and the rest keep the user's exact order.
  assert.deepEqual(chain.map((c) => c.id), ['anthropic', 'groq', 'gemini', 'openrouter']);
  assert.equal(chain[0].strong, true);
  assert.equal(chain[3].strong, false);
  assert.ok(!chain.some((c) => c.id === 'manus'));
});

test('callOrchestrated: a saved-key strong provider answers through the gateway and is recorded', async () => {
  const db = fakeDb();
  await seedNetwork(db, { pricingKnown: true });
  await db.collection('agent_limits').insertOne({ _id: 'builtin-researcher', riskCeiling: 'R4', runBudgetUsd: 1, monthlyBudgetUsd: 5 }); // the runner's monthly ceiling starts at 0; this test uses a priced provider, so it grants one
  await db.collection('net_credentials').insertOne({ _id: 'anthropic', ...seal('anthropic', 'sk-ant-test'), status: 'ok' });
  const f = stubFetch({ 'https://api.anthropic.com/v1/messages': { body: { content: [{ text: 'hello from claude' }] } } });
  try {
    const out = await callOrchestrated(db, 'writing', [{ role: 'user', content: 'hi' }], async () => ({ ok: false as const, error: 'no env' }));
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.provider, 'anthropic');
      assert.equal(out.text, 'hello from claude');
    }
  } finally {
    f.restore();
  }
});

test('callOrchestrated: an approval-requiring provider is skipped with a note, the env chain answers', async () => {
  const db = fakeDb();
  await seedNetwork(db, { pricingKnown: false }); // unpriced call -> approval required
  await db.collection('agent_limits').insertOne({ _id: 'builtin-researcher', riskCeiling: 'R4', runBudgetUsd: 1, monthlyBudgetUsd: 5 }); // the runner's monthly ceiling starts at 0; this test uses a priced provider, so it grants one
  await db.collection('net_credentials').insertOne({ _id: 'anthropic', ...seal('anthropic', 'sk-ant-test'), status: 'ok' });
  const f = stubFetch({});
  try {
    const out = await callOrchestrated(db, 'writing', [{ role: 'user', content: 'hi' }], async () => ({ ok: true as const, text: 'env answer', model: 'gemini/x' }));
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.provider, 'env-chain');
      assert.ok((out.notes ?? []).some((n) => n.includes('needs approval')));
    }
    const audits = await db.collection('net_audit').find({}).toArray();
    assert.ok(audits.some((a: any) => a.type === 'orchestrator_skip'));
    // The pending approval stays visible in WAITING FOR YOU; the run never paused for it.
    const approvals = await db.collection('net_approvals').find({}).toArray();
    assert.ok(approvals.some((a: any) => a.status === 'pending' && a.provider === 'anthropic'));
  } finally {
    f.restore();
  }
});

test('runner: runStart stores the task type, a step through the orchestrator records the provider', async () => {
  const db = fakeDb();
  await seedNetwork(db, { pricingKnown: true });
  await db.collection('agent_limits').insertOne({ _id: 'builtin-researcher', riskCeiling: 'R4', runBudgetUsd: 1, monthlyBudgetUsd: 5 }); // the runner's monthly ceiling starts at 0; this test uses a priced provider, so it grants one
  await db.collection('net_credentials').insertOne({ _id: 'anthropic', ...seal('anthropic', 'sk-ant-test'), status: 'ok' });
  const f = stubFetch({ 'https://api.anthropic.com/v1/messages': { body: { content: [{ text: '{"action":"finish","title":"Mars essay","report":"A sourced essay about mars exploration."}' }] } } });
  try {
    const start = await runStart(db, 'write an essay about mars');
    assert.equal(start.ok, true);
    const doc = await db.collection('runs').findOne({ _id: start.id });
    assert.equal(doc.taskType, 'writing');
    const step = await runStep(db, start.id);
    assert.equal(step.ok, true);
    assert.equal(step.run.status, 'done');
    assert.equal(step.run.taskType, 'writing');
    assert.ok(step.run.steps.some((s: any) => s.provider === 'anthropic'));
    const audits = await db.collection('net_audit').find({}).toArray();
    assert.ok(audits.some((a: any) => a.type === 'orchestrator_pick'));
  } finally {
    f.restore();
  }
});
