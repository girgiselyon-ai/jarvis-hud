/** Batch C final stage: paid OpenAI tools behind priced approval cards - exact-payload approval, ceiling,
 *  one job = one execution, real cost recorded after the run, honest states. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposePaidTool, decidePaidTool, paidToolSweep, estimatePaidTool, PAID_TOOLS } from '../api/_lib/paid-tools.js';
import { fakeDb } from './fakedb.js';

const realFetch = globalThis.fetch;
const ENV_KEYS = ['OPENAI_API_KEY', 'OPENROUTER_API_KEY'] as const;
function withEnv(fn: () => Promise<void>): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  return fn().finally(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } globalThis.fetch = realFetch; });
}
const okResponses = () => new Response(JSON.stringify({
  output: [
    { type: 'web_search_call', id: 'ws_1', action: { type: 'search', queries: ['news today'] } },
    { type: 'message', content: [{ type: 'output_text', text: 'A good thing happened today.', annotations: [{ type: 'url_citation', url: 'https://example.com/story', title: 'The story' }] }] },
  ],
  usage: { input_tokens: 1800, output_tokens: 600 },
}), { status: 200, headers: { 'content-type': 'application/json' } });

test('the estimate lists its components honestly', () => {
  const { estUsd, parts } = estimatePaidTool('openai_web_search');
  assert.equal(estUsd, +(0.01 + (2000 * 8 + 1000 * 40) / 1_000_000).toFixed(4));
  assert.match(parts, /1 search call \$0\.01/);
  assert.match(parts, /gpt-6\.2-astra/);
  assert.match(PAID_TOOLS.openai_web_search.source, /developers\.openai\.com/);
});

test('propose creates one waiting card with the price, runs nothing, dedupes the same request', () => withEnv(async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openai_web_search', 'positive news today');
  assert.equal(r.ok, true);
  assert.equal(r.job.state, 'WAITING_APPROVAL');
  assert.equal(r.job.estimateUsd > 0.01, true); // search call plus token estimate
  const again = await proposePaidTool(db, 'openai_web_search', 'positive news today');
  assert.equal(again.job._id, r.job._id); // no second card for the same exact request
}));

test('no OpenAI key: honest error at propose time, no card', () => withEnv(async () => {
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openai_web_search', 'anything');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no OpenAI key/);
  const cards = await db.collection('paid_jobs').find({}).toArray();
  assert.equal(cards.length, 0);
}));

test('approval needs the exact hash and a ceiling above the estimate; execution settles the real cost', () => withEnv(async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  globalThis.fetch = (async () => okResponses()) as any;
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openai_web_search', 'positive news today');
  const job = r.job!;
  const badHash = await decidePaidTool(db, job._id, true, 1, 'wrong');
  assert.equal(badHash.ok, false);
  assert.match(badHash.error ?? '', /exact request/);
  const lowCeiling = await decidePaidTool(db, job._id, true, 0.001, job.hash);
  assert.equal(lowCeiling.ok, false);
  assert.match(lowCeiling.error ?? '', /below the estimate/);
  const done = await decidePaidTool(db, job._id, true, 0.5, job.hash);
  assert.equal(done.ok, true);
  assert.equal(done.job.state, 'SUCCEEDED');
  // real cost: 1 search call ($0.01) + 1800 in / 600 out tokens at $8/$40 per 1M
  assert.equal(done.job.spentUsd, +(0.01 + (1800 * 8 + 600 * 40) / 1_000_000).toFixed(4));
  assert.match(done.job.result.text, /good thing happened/);
  assert.deepEqual(done.job.result.citations, [{ url: 'https://example.com/story', title: 'The story' }]);
  const audits = await db.collection('net_audit').find({ type: 'paid_tool_done' }).toArray();
  assert.match(audits[0].detail, /real cost/);
  // a second decide on the same job never executes twice
  const twice = await decidePaidTool(db, job._id, true, 0.5, job.hash);
  assert.equal(twice.ok, false);
}));

test('rejection cancels honestly and the sweep reports finished jobs once', () => withEnv(async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  globalThis.fetch = (async () => okResponses()) as any;
  const db = fakeDb();
  const a = await proposePaidTool(db, 'openai_web_search', 'first question');
  await decidePaidTool(db, a.job!._id, true, 0.5, a.job!.hash);
  const b = await proposePaidTool(db, 'openai_web_search', 'second question');
  const rej = await decidePaidTool(db, b.job!._id, false);
  assert.equal(rej.job.state, 'CANCELLED');
  const sweep1 = await paidToolSweep(db);
  assert.equal(sweep1.length, 1); // only the succeeded one
  assert.equal(sweep1[0].state, 'SUCCEEDED');
  const sweep2 = await paidToolSweep(db);
  assert.equal(sweep2.length, 0); // reported once, never repeated
}));

test('DLP-blocked queries never create a card', () => withEnv(async () => {
  process.env.OPENAI_API_KEY = 'sk-test';
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openai_web_search', 'news about sk-' + 'a'.repeat(40));
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /DLP/);
}));

const okAudio = () => new Response(new Uint8Array(2048).fill(7), { status: 200, headers: { 'content-type': 'audio/mpeg' } });

test('openrouter paid voice: char-priced card, approval runs once, audio stored and cost recorded as the labeled estimate', () => withEnv(async () => {
  process.env.OPENROUTER_API_KEY = 'or-test';
  globalThis.fetch = (async () => okAudio()) as any;
  const db = fakeDb();
  const text = 'a short line to speak';
  const r = await proposePaidTool(db, 'openrouter_tts', text);
  assert.equal(r.ok, true);
  const inTok = Math.ceil(text.length / 4);
  const outTok = Math.ceil(text.length / 2);
  const expected = +Math.max(0.0001, (inTok * 0.23 + outTok * 1.87) / 1_000_000).toFixed(6);
  assert.equal(r.job.estimateUsd, expected);
  assert.match(r.job.estimateParts, /no usage/);
  const done = await decidePaidTool(db, r.job._id, true, expected, r.job.hash);
  assert.equal(done.ok, true);
  assert.equal(done.job.state, 'SUCCEEDED');
  assert.equal(done.job.result.kind, 'audio');
  assert.equal(done.job.result.mime, 'audio/mpeg');
  assert.equal(done.job.result.size, 2048);
  assert.equal(done.job.spentUsd, expected); // estimate is the recorded cost, labeled
  assert.match(done.job.spentNote, /no usage/);
  const stored = await db.collection('media_results').findOne({ _id: r.job._id });
  assert.equal(stored?.size, 2048); // playable through the existing media_result action
}));

test('openrouter paid voice: no key, no card', () => withEnv(async () => {
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openrouter_tts', 'say this');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no OpenRouter key/);
}));

test('openai paid voice (gpt-4o-mini-tts): priced card, approval runs once, audio stored with the estimate labeled as the cost', () => withEnv(async () => {
  process.env.OPENAI_API_KEY = 'oa-test';
  let called = 0;
  globalThis.fetch = (async (url: any, init: any) => {
    called++;
    assert.equal(String(url), 'https://api.openai.com/v1/audio/speech');
    const body = JSON.parse(String(init?.body ?? '{}'));
    assert.equal(body.model, 'gpt-4o-mini-tts');
    assert.equal(body.voice, 'alloy');
    return okAudio();
  }) as any;
  const db = fakeDb();
  const text = 'a short line to speak';
  const r = await proposePaidTool(db, 'openai_tts', text);
  assert.equal(r.ok, true);
  const inTok = Math.ceil(text.length / 4);
  const outTok = Math.ceil(text.length / 2);
  const expected = +Math.max(0.0001, (inTok * 0.6 + outTok * 12) / 1_000_000).toFixed(6);
  assert.equal(r.job.estimateUsd, expected);
  assert.equal(called, 0); // nothing runs before approval
  const done = await decidePaidTool(db, r.job._id, true, expected, r.job.hash);
  assert.equal(done.ok, true);
  assert.equal(called, 1);
  assert.equal(done.job.state, 'SUCCEEDED');
  assert.equal(done.job.result.mime, 'audio/mpeg');
  assert.equal(done.job.spentUsd, expected);
  assert.match(done.job.spentNote, /no usage/);
  const stored = await db.collection('media_results').findOne({ _id: r.job._id });
  assert.equal(stored?.size, 2048);
}));

test('openai paid voice: no OpenAI key, honest error, no card', () => withEnv(async () => {
  const db = fakeDb();
  const r = await proposePaidTool(db, 'openai_tts', 'say this');
  assert.equal(r.ok, false);
  assert.match(r.error ?? '', /no OpenAI key/);
}));
