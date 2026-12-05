// Chat now passes the same gates every other path passes: policy, kill switch, privacy, DLP, the monthly caps
// and the ledger. The inference call skips the per-call approval card (the monthly cap governs it); tool calls
// keep their own gates, which is why nothing here weakens an approval.
//
// These tests exercise the handler end to end against the in-memory store with the provider stubbed, so the
// assertion is about what the server does, not about what a mock of the server would do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { sha, signSid } from '../api/_lib/session.ts';
import { masterKey } from '../api/_lib/brain.ts';
import { seal } from '../api/_lib/seal.ts';
import handler from '../api/chat.ts';

process.env.JARVIS_TEST_DB = '1';
process.env.GROQ_API_KEY = 'test-key-never-used';
process.env.JARVIS_MASTER_KEY = 'test-master-key-that-is-long-enough-0001';

const GLOBAL = { _id: 'global', networkEnabled: true, killSwitch: { active: false }, globalMonthlyLimitUsd: 10, approvalThresholdUsd: 0.5, paidExecutionRequiresApproval: true };

async function run(db: any, body: any) {
  (globalThis as any).__jarvisTestDb = db;
  const token = 'tok-' + Math.random().toString(36).slice(2);
  const now = new Date();
  await db.collection('sessions').insertOne({ _id: sha(token), csrf: 'csrf1', createdAt: now, lastSeen: now, revoked: false, ua: 't' });
  const out: any = { status: 0, json: null, raw: '' };
  const res: any = { setHeader() {}, status(c: number) { out.status = c; return res; }, json(j: any) { out.json = j; return res; }, end() { return res; }, write(c: string) { out.raw += String(c); return true; } };
  await handler({ method: 'POST', body, headers: { cookie: `jv_sid=${token}.${await signSid(token)}`, 'x-csrf-token': 'csrf1' }, query: {} }, res);
  return out;
}

// opMode 'standard' keeps stage-3.5 task routing out of the way, so the selected brain is the one under test.
const turn = (text: string, opMode?: string) => ({ contents: [{ role: 'user', parts: [{ text }] }], query: text, stream: false, round: 0, ...(opMode ? { opMode } : {}) });

/** A provider with a sealed key, enabled and privacy-reviewed: the shape the panel writes. */
async function provider(db: any, id: string, policy: Record<string, unknown>) {
  await db.collection('net_credentials').insertOne({ _id: id, ...seal(id, `${id}-test-key`, masterKey()!), last4: 'test', status: 'verified' });
  await db.collection('net_policy').insertOne({ _id: id, enabled: true, privacyPolicyAccepted: true, pricingKnown: true, ...policy });
}

function stub(content: string) {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (url: any) => {
    seen.push(String(url));
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 3 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return { seen, restore: () => { globalThis.fetch = real; } };
}

test('a chat turn writes one settled row to the ledger', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  const s = stub('hello from the brain');
  try {
    const r = await run(db, turn('hello'));
    assert.equal(r.status, 200);
    assert.equal(r.json.text, 'hello from the brain');
    assert.equal(r.json.route.provider, 'groq');
  } finally {
    s.restore();
  }
  const rows = db.collection('net_budget').rows.filter((x: any) => x.provider === 'groq');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'settled');
  // Groq is a proven zero-cost call, so it records $0: a free call must not consume a dollar cap either.
  assert.equal(Number(rows[0].usd), 0);
  assert.equal(rows[0].month, new Date().toISOString().slice(0, 7));
});

test('the monthly cap moves the turn to a free provider and says so in one line', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  // Gemini is at its cap: a free tier with a configured limit is still a limit.
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  const s = stub('answered by groq');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /answered by groq/);
    assert.match(String(r.json.text), /Replied from Groq/);
    assert.match(String(r.json.text), /reached its monthly limit/);
    assert.equal(r.json.route.provider, 'groq');
    assert.equal(r.json.route.capFallback.from, 'gemini');
    assert.equal(r.json.route.capFallback.to, 'groq');
    // Never another paid provider: every call the stub saw went to the free one.
    assert.equal(s.seen.length, 1);
    assert.match(s.seen[0], /api\.groq\.com/);
  } finally {
    s.restore();
  }
});

test('with no eligible free provider the turn refuses and says what is needed', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  // The only free fallback is capped too, so nothing eligible is left.
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true, privacyPolicyAccepted: true, pricingKnown: true, monthlySpendLimitUsd: 0.000001 });
  const s = stub('must never be called');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /no free provider is eligible/);
    assert.match(String(r.json.text), /monthly limit/);
    assert.equal(s.seen.length, 0);
  } finally {
    s.restore();
  }
});

test('the single-turn ceiling refuses instead of downgrading', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL, chatTurnCapUsd: 0.0001 });
  // A paid brain: a zero-cost call records $0 and is never over a ceiling, which is the point of the ceiling.
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 5 });
  const s = stub('must never be called');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /per-turn ceiling/);
    assert.match(String(r.json.text), /Nothing was sent/);
    assert.equal(s.seen.length, 0);
  } finally {
    s.restore();
  }
});

test('the kill switch stops a chat turn before any provider is called', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL, killSwitch: { active: true, reason: 'test' } });
  const s = stub('must never be called');
  try {
    const r = await run(db, turn('hello'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /kill switch is on/);
    assert.equal(s.seen.length, 0);
  } finally {
    s.restore();
  }
});

test('DLP stops a chat prompt that carries a key, and the ledger stays empty', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  const s = stub('must never be called');
  try {
    const r = await run(db, turn('here is my key sk-abcdefghijklmnopqrstuvwx what do you think'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /data-loss guard/);
    assert.equal(s.seen.length, 0);
  } finally {
    s.restore();
  }
  assert.equal(db.collection('net_budget').rows.length, 0);
});

/** A streaming provider: OpenAI-style SSE chunks, which is what the server parses on the stream path. */
function stubStream(text: string) {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (url: any) => {
    seen.push(String(url));
    const body = `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as any;
  return { seen, restore: () => { globalThis.fetch = real; } };
}

test('a PAID model on a free-listed provider is never chosen by the cap fallback', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['openrouter'] });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  // OpenRouter sits in the free-pricing list, and this model on it is paid. It must not answer after a cap.
  await provider(db, 'openrouter', { allowedModels: ['openai/gpt-4o-mini'], monthlySpendLimitUsd: 5 });
  const s = stub('answered by groq');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /Replied from Groq/);
    assert.equal(r.json.route.capFallback.to, 'groq');
    assert.match(String(r.json.route.fallback ?? ''), /not a zero-cost model/);
    // The whole point: no request ever reached the paid provider.
    assert.ok(s.seen.length > 0);
    for (const u of s.seen) assert.match(u, /api\.groq\.com/);
  } finally {
    s.restore();
  }
});

test('an openrouter :free model is eligible and answers after a cap', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['openrouter'] });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  await provider(db, 'openrouter', { allowedModels: ['meta-llama/llama-3.1-8b-instruct:free'], monthlySpendLimitUsd: 5 });
  const s = stub('answered by the free model');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /answered by the free model/);
    assert.match(String(r.json.text), /Replied from /);
    assert.equal(r.json.route.capFallback.from, 'gemini');
    assert.equal(r.json.route.capFallback.to, 'openrouter');
    assert.ok(s.seen.length > 0);
    for (const u of s.seen) assert.match(u, /openrouter\.ai/);
  } finally {
    s.restore();
  }
});

test('the cap notice is in the streamed text the client receives, not only in the final payload', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  const s = stubStream('answered by groq');
  try {
    const r = await run(db, { ...turn('hello', 'standard'), stream: true });
    assert.equal(r.status, 200);
    // A delta carries the line, so a renderer that only shows streamed text still shows it.
    assert.match(r.raw, /"d":"\\n\\nReplied from Groq: Gemini reached its monthly limit\."/);
    // And the final payload carries it too, plus a machine-readable notice.
    const done = r.raw.split('\n\n').find((b: string) => b.includes('"done":true'));
    assert.ok(done, 'no done event was written');
    assert.match(String(done), /Replied from Groq/);
    assert.match(String(done), /"notice":\{"from":"Gemini","to":"Groq"/);
  } finally {
    s.restore();
  }
});

/** Like stub(), but keeps the request bodies: the payload-size tests need what was actually sent. */
function stubCapture(text: string) {
  const real = globalThis.fetch;
  const bodies: Array<{ url: string; body: string }> = [];
  globalThis.fetch = (async (url: any, init: any) => {
    bodies.push({ url: String(url), body: String(init?.body ?? '') });
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 5, completion_tokens: 3 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return { bodies, restore: () => { globalThis.fetch = real; } };
}

test('an exhausted global monthly cap cannot be bypassed by a small paid call', async () => {
  const db = fakeDb();
  // 5.8 cents already committed this month against a 6 cent cap. One more reply estimates at well under a
  // cent, and that is exactly the case the old exemption let through.
  await db.collection('net_policy').insertOne({ ...GLOBAL, globalMonthlyLimitUsd: 0.06 });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 5 });
  const month = new Date().toISOString().slice(0, 7);
  await db.collection('net_budget').insertOne({ provider: 'openai', usd: 0.058, status: 'settled', month, at: new Date().toISOString() });
  const s = stub('answered by groq');
  try {
    const r = await run(db, turn('hello', 'standard'));
    assert.equal(r.status, 200);
    assert.equal(r.json.route.capFallback.from, 'gemini');
    assert.equal(r.json.route.capFallback.to, 'groq');
    assert.match(String(r.json.route.fallback ?? ''), /global monthly cap is used up/);
    for (const u of s.seen) assert.match(u, /api\.groq\.com/);
  } finally {
    s.restore();
  }
});

test('the zero-cost model receives a request it can actually accept', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ ...GLOBAL });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await provider(db, 'gemini', { allowedModels: ['gemini-flash-lite-latest'], monthlySpendLimitUsd: 0.000001 });
  const s = stubCapture('answered by groq');
  try {
    const r = await run(db, turn('hi there', 'standard'));
    assert.equal(r.status, 200);
    assert.match(String(r.json.text), /answered by groq/);
    const sent = JSON.parse(s.bodies[0].body);
    // The 56 tool declarations alone are ~10,000 tokens, over Groq's documented 8,000 TPM: they are dropped.
    assert.equal(sent.tools, undefined);
    const tokens = Math.ceil(s.bodies[0].body.length / 4);
    assert.ok(tokens <= 6000, `the fitted request was ${tokens} tokens, over the 6,000 the fitter targets`);
    assert.equal(sent.model, 'openai/gpt-oss-20b');
    assert.match(String(r.json.route.fallback ?? ''), /dropped to fit Groq/);
  } finally {
    s.restore();
  }
});
