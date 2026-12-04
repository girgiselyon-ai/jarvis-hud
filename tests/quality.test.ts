// Stage 10: the quality layer. Verdict parsing, independent-critic selection (never the author),
// and a full runner pass where the critic rejects the draft and the author revises it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { parseCritique, critiqueDraft } from '../api/_lib/quality.ts';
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

const seedTwoBrains = async (db: any) => {
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['anthropic', 'openai'] });
  for (const id of ['anthropic', 'openai']) {
    await db.collection('net_policy').insertOne({ _id: id, enabled: true, privacyPolicyAccepted: true, pricingKnown: true, monthlySpendLimitUsd: 100 });
    await db.collection('net_credentials').insertOne({ _id: id, ...seal(id, `sk-${id}-test`), status: 'ok' });
  }
  // The runner's monthly ceiling starts at $0; these tests use priced providers, so they grant one.
  await db.collection('agent_limits').insertOne({ _id: 'builtin-researcher', riskCeiling: 'R4', runBudgetUsd: 1, monthlyBudgetUsd: 100 });
};

test('parseCritique: clear verdicts parse, junk does not, issues are capped and sliced', () => {
  assert.deepEqual(parseCritique('{"ok":true}'), { pass: true, issues: [] });
  assert.deepEqual(parseCritique('note {"ok":false,"issues":["missing sources"]} tail'), { pass: false, issues: ['missing sources'] });
  assert.equal(parseCritique('no json here'), null);
  assert.equal(parseCritique('{"ok":"yes"}'), null);
  const many = parseCritique(`{"ok":false,"issues":["1","2","3","4","5","6","7"]}`);
  assert.equal(many!.issues.length, 5);
});

test('critiqueDraft: an independent brain reviews; the author is never its own critic', async () => {
  const db = fakeDb();
  await seedTwoBrains(db);
  const f = stubFetch({
    'https://api.anthropic.com/v1/messages': { body: { content: [{ text: '{"ok":true}' }] } },
    'https://api.openai.com/v1/chat/completions': { body: { choices: [{ message: { content: '{"ok":false,"issues":["thin"]}' } }] } },
  });
  try {
    // author was the env chain -> the first keyed strong brain critiques
    const q = await critiqueDraft(db, 'write about mars', 'a draft', 'env-chain', 'writing');
    assert.equal(q.ok, true);
    if (q.ok) {
      assert.equal(q.critic, 'anthropic');
      assert.equal(q.pass, true);
    }
    // author was anthropic itself -> anthropic is excluded, openai answers instead
    const q2 = await critiqueDraft(db, 'write about mars', 'a draft', 'anthropic', 'writing');
    assert.equal(q2.ok, true);
    if (q2.ok) {
      assert.equal(q2.critic, 'openai');
      assert.equal(q2.pass, false);
      assert.deepEqual(q2.issues, ['thin']);
    }
  } finally {
    f.restore();
  }
});

test('critiqueDraft: no independent critic available -> ok:false, no theater', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['anthropic'] });
  await db.collection('net_policy').insertOne({ _id: 'anthropic', enabled: true, privacyPolicyAccepted: true, pricingKnown: true, monthlySpendLimitUsd: 100 });
  await db.collection('net_credentials').insertOne({ _id: 'anthropic', ...seal('anthropic', 'sk-ant-test'), status: 'ok' });
  const f = stubFetch({ 'https://api.anthropic.com/v1/messages': { body: { content: [{ text: '{"ok":true}' }] } } });
  try {
    // the only keyed brain IS the author -> no independent critic, honest refusal
    const q = await critiqueDraft(db, 'g', 'd', 'anthropic', 'writing');
    assert.equal(q.ok, false);
    // but anthropic can critique a draft the env chain wrote
    const q2 = await critiqueDraft(db, 'g', 'd', 'env-chain', 'writing');
    assert.equal(q2.ok, true);
    if (q2.ok) assert.equal(q2.critic, 'anthropic');
  } finally {
    f.restore();
  }
});

test('runner: a failing critique sends the draft back once, the revision is then accepted', async () => {
  const db = fakeDb();
  await seedTwoBrains(db);
  let anthropicCalls = 0;
  const f = stubFetch({
    'https://api.anthropic.com/v1/messages': () => {
      anthropicCalls += 1;
      const report = anthropicCalls === 1 ? 'First draft without sources.' : 'Revised report with sources: NASA, ESA mission pages.';
      return { body: { content: [{ text: JSON.stringify({ action: 'finish', title: 'Mars', report }) }] } };
    },
    'https://api.openai.com/v1/chat/completions': { body: { choices: [{ message: { content: '{"ok":false,"issues":["no sources cited"]}' } }] } },
  });
  try {
    const start = await runStart(db, 'write an essay about mars');
    assert.equal(start.ok, true);
    const s1 = await runStep(db, start.id);
    assert.equal(s1.ok, true);
    assert.equal(s1.run.status, 'running'); // rejected once, not done
    const review = s1.run.steps.find((s: any) => s.kind === 'review');
    assert.ok(review, 'a review step was recorded');
    assert.equal(review.provider, 'openai'); // the critic is not the author (anthropic)
    assert.ok(review.text.includes('no sources cited'));
    const s2 = await runStep(db, start.id);
    assert.equal(s2.run.status, 'done'); // one round only, then accepted
    assert.ok(String(s2.run.report).includes('Revised report'));
    const audits = await db.collection('net_audit').find({}).toArray();
    assert.ok(audits.some((a: any) => a.type === 'quality_review'));
  } finally {
    f.restore();
  }
});

test('critiqueDraft: a different env-chain model can critique when no keyed provider answers', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  const brainFn = async (_msgs: any, skip?: string) =>
    skip === 'gemini/author-model'
      ? ({ ok: true as const, text: '{"ok":false,"issues":["claims modules that do not exist"]}', model: 'gemini/critic-model' })
      : ({ ok: false as const, error: 'no other model' });
  const q = await critiqueDraft(db, 'build the app', 'a draft', 'env-chain', 'build', brainFn, 'gemini/author-model');
  assert.equal(q.ok, true);
  if (q.ok) {
    assert.equal(q.critic, 'env-chain');
    assert.equal(q.criticModel, 'gemini/critic-model');
    assert.equal(q.pass, false);
    assert.deepEqual(q.issues, ['claims modules that do not exist']);
  }
});

test('critiqueDraft: the env critic is never the author model itself', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  // Only the author's own model answers: no independent critic, honest ok:false.
  const sameOnly = async () => ({ ok: true as const, text: '{"ok":true}', model: 'gemini/author-model' });
  const q = await critiqueDraft(db, 'g', 'd', 'env-chain', 'build', sameOnly as any, 'gemini/author-model');
  assert.equal(q.ok, false);
});

test('verifiedFilesBlock: the finish report lists what the run actually wrote, labeled by source', async () => {
  const { verifiedFilesBlock } = await import('../api/_lib/runner.ts');
  const db = fakeDb(); // no Drive connected: falls back to the runner's per-write record, labeled
  const block = await verifiedFilesBlock(db, { mode: 'build', files: ['PLAN.md', 'page.tsx'], folder: 'dog-shelter-saas-2xs4' });
  assert.ok(block.includes('Files this run actually produced'));
  assert.ok(block.includes('- PLAN.md'));
  assert.ok(block.includes('- page.tsx'));
  assert.ok(block.includes('recorded by the runner'));
  assert.ok(block.includes("model's own unverified claim"));
  // research runs carry no files block
  assert.equal(await verifiedFilesBlock(db, { mode: 'research', files: [], folder: '' }), '');
});

test('C2 regression: criteria set on a run survive to the finish and land in the report with verdicts', async () => {
  const db = fakeDb();
  await seedTwoBrains(db);
  let calls = 0;
  const f = stubFetch({
    'https://api.anthropic.com/v1/messages': () => {
      calls += 1;
      const text = calls === 1
        ? JSON.stringify({ action: 'search', query: 'mars missions', criteria: ['cites real sources', 'stays under one page'] })
        : JSON.stringify({ action: 'finish', title: 'Mars', report: 'Mars report with sources: NASA, ESA.' });
      return { body: { content: [{ text }] } };
    },
    'https://api.openai.com/v1/chat/completions': { body: { choices: [{ message: { content: '{"ok":true,"criteria":[{"item":"cites real sources","met":true},{"item":"stays under one page","met":false}]}' } }] } },
  });
  try {
    const start = await runStart(db, 'write an essay about mars');
    assert.equal(start.ok, true);
    const s1 = await runStep(db, start.id);
    assert.ok(s1.run.steps.some((s: any) => s.kind === 'criteria'), 'criteria step is visible');
    assert.deepEqual(s1.run.acceptance, ['cites real sources', 'stays under one page'], 'criteria persist through the action branch');
    const s2 = await runStep(db, start.id);
    assert.equal(s2.run.status, 'done');
    assert.match(String(s2.run.report), /Acceptance criteria \(judged by openai/);
    assert.match(String(s2.run.report), /- \[met\] cites real sources/);
    assert.match(String(s2.run.report), /- \[NOT MET\] stays under one page/);
    const doc = await db.collection('runs').findOne({ _id: start.id });
    assert.deepEqual(doc!.acceptance, ['cites real sources', 'stays under one page']);
    assert.ok(Array.isArray(doc!.criteriaResult) && doc!.criteriaResult.length === 2);
  } finally {
    f.restore();
  }
});
