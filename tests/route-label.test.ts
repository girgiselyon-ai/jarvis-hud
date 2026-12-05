import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeLabelFor } from '../src/lib/route-label.ts';

const RAW = 'Gemini: the global monthly cap is used up ($0.1713 of $0.18); Gemini: skipped, a cap was hit and this provider has no zero-cost model; Gemini: skipped, a cap was hit and this provider has no zero-cost model; Gemini: skipped, a cap was hit and this provider has no zero-cost model; OpenAI: skipped, a cap was hit and this provider has no zero-cost model; OpenAI: skipped, a cap was hit and this provider has no zero-cost model';

test('the route line says each provider once, with a count', () => {
  const line = routeLabelFor({ requested: 'automatic', resolved: 'standard', model: 'groq/openai/gpt-oss-20b', reason: 'real provider selected; cap fallback to Groq', fallback: RAW })!;
  assert.match(line, /^AUTO > STANDARD \(gpt-oss-20b\): real provider selected; cap fallback to Groq \| FALLBACK: /);
  assert.equal((line.match(/Gemini/g) ?? []).length, 1, 'Gemini appears once');
  assert.match(line, /Gemini x4: the global monthly cap is used up/);
  assert.match(line, /OpenAI x2: skipped/);
  assert.ok(line.length < 400, `line stays short, was ${line.length}`);
});

test('no fallback means no FALLBACK part, and no route means no line', () => {
  assert.equal(routeLabelFor({ requested: 'set', resolved: 'deep_thinking', model: 'gemini/gemini-pro', reason: 'chosen' }), 'SET > DEEP (gemini-pro): chosen');
  assert.equal(routeLabelFor(null), undefined);
});
