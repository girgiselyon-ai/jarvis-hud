import test from 'node:test';
import assert from 'node:assert/strict';
import { healthOfRows, isBudgetBlock, BUDGET_CODES } from '../api/_lib/health.js';

const now = Date.parse('2026-12-04T10:00:00.000Z');
const at = (minAgo: number) => new Date(now - minAgo * 60000).toISOString();
const since = now - 24 * 3600 * 1000;

test('a refusal at the monthly limit is counted as blocked, never as a failure', () => {
  const rows = [
    { at: at(5), type: 'dispatch_denied', target: 'gemini', detail: 'provider budget exceeded (monthly limit)', code: 'budget_exhausted' },
    { at: at(9), type: 'dispatch_denied', target: 'gemini', detail: 'provider budget exceeded (monthly limit)', code: 'budget_exhausted' },
    { at: at(30), type: 'dispatch_ok', target: 'gemini', detail: 'flash est $0' },
  ];
  const h = healthOfRows(rows, 'gemini', since);
  assert.equal(h.blocked24h, 2);
  assert.equal(h.fail24h, 0, 'a budget refusal never reads as an error');
  assert.equal(h.ok24h, 1);
  assert.equal(h.lastError, null, 'the last error is a real error, not a refusal');
});

test('a real provider error is counted as a failure and not as a block', () => {
  const rows = [
    { at: at(3), type: 'dispatch_failed', target: 'openai', detail: '429 rate limited' },
    { at: at(20), type: 'dispatch_denied', target: 'openai', detail: 'provider budget exceeded (monthly limit)', code: 'budget_exhausted' },
  ];
  const h = healthOfRows(rows, 'openai', since);
  assert.equal(h.fail24h, 1);
  assert.equal(h.blocked24h, 1);
  assert.equal(h.lastError?.detail, '429 rate limited');
});

test('the counters are per provider and inside the 24 hour window', () => {
  const rows = [
    { at: at(10), type: 'dispatch_failed', target: 'groq', detail: 'boom' },
    { at: at(10), type: 'dispatch_failed', target: 'manus', detail: 'boom' },
    { at: at(60 * 30), type: 'dispatch_failed', target: 'groq', detail: 'old' },
  ];
  assert.equal(healthOfRows(rows, 'groq', since).fail24h, 1, 'the 30 hour old row is outside the window');
  assert.equal(healthOfRows(rows, 'manus', since).fail24h, 1);
  assert.equal(healthOfRows(rows, 'nobody', since).fail24h, 0);
});

test('the budget codes are a closed, known set', () => {
  assert.deepEqual(BUDGET_CODES.filter((c) => !isBudgetBlock({ code: c })), []);
  assert.equal(isBudgetBlock({ code: 'budget_exhausted' }), true);
  assert.equal(isBudgetBlock({ code: 'something else' }), false);
  assert.equal(isBudgetBlock({}), false);
});
