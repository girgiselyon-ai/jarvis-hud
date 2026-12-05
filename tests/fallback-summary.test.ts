import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackLines, summarizeFallback } from '../src/lib/fallback-summary.ts';

const RAW = 'Gemini: the global monthly cap is used up ($0.1205 of $0.13); Gemini: skipped, a cap was hit and this provider has no zero-cost model; Gemini: skipped, a cap was hit and this provider has no zero-cost model; OpenAI: skipped, a cap was hit and this provider has no zero-cost model; OpenAI: skipped, a cap was hit and this provider has no zero-cost model; Manus: skipped, a cap was hit and this provider has no zero-cost model; openai/gpt-oss-20b: tool declarations dropped to fit Groq\'s 6000-token request allowance';

test('one line per provider, with how many times it was tried', () => {
  const lines = fallbackLines(RAW);
  assert.deepEqual(lines.map((l) => l.label), ['Gemini', 'OpenAI', 'Manus', 'openai/gpt-oss-20b']);
  assert.equal(lines[0].count, 3);
  assert.equal(lines[1].count, 2);
  assert.match(lines[0].reason, /the global monthly cap is used up/);
});

test('the banner stays short: at most three lines, and it says what was left out', () => {
  const out = summarizeFallback(RAW, 3);
  assert.equal(out.length, 3);
  assert.match(out[0], /^Gemini x3: /);
  assert.match(out[2], /^and 2 more$/);
});

test('a note that already fits is returned unchanged in meaning', () => {
  const out = summarizeFallback('Groq: 413 request too large', 3);
  assert.deepEqual(out, ['Groq: 413 request too large']);
});

test('empty input produces no lines', () => {
  assert.deepEqual(summarizeFallback(''), []);
  assert.deepEqual(fallbackLines('   '), []);
});
