import test from 'node:test';
import assert from 'node:assert/strict';
import { backoffMs, classifyFault, MAX_ATTEMPTS, withRetry } from '../api/_lib/fault.js';

test('a rate limit is retryable and a bad key is not', () => {
  const rl = classifyFault(new Error('provider returned 429'));
  assert.equal(rl.code, 'rate_limit');
  assert.equal(rl.retryable, true);
  const auth = classifyFault(new Error('provider returned 401'));
  assert.equal(auth.code, 'auth');
  assert.equal(auth.retryable, false);
  const bad = classifyFault(new Error('provider returned 400'));
  assert.equal(bad.code, 'bad_request');
  assert.equal(bad.retryable, false);
});

test('a kill-switch abort is never retried', () => {
  const e = new Error('The operation was aborted');
  e.name = 'AbortError';
  const f = classifyFault(e);
  assert.equal(f.code, 'aborted');
  assert.equal(f.retryable, false);
});

test('the 369 backoff is 3, 6, 9 and stops at three attempts', () => {
  assert.deepEqual([backoffMs(1), backoffMs(2), backoffMs(3), backoffMs(9)], [3000, 6000, 9000, 9000]);
  assert.equal(MAX_ATTEMPTS, 3);
});

test('a retryable fault is tried again and can succeed', async () => {
  const waits: number[] = [];
  let calls = 0;
  const out = await withRetry(async () => { calls += 1; if (calls < 3) throw new Error('provider returned 503'); return 'ok'; }, { wait: async (ms) => { waits.push(ms); } });
  assert.equal(out.ok, true);
  assert.equal(out.value, 'ok');
  assert.equal(out.attempts, 3);
  assert.deepEqual(waits, [3000, 6000]);
  assert.deepEqual(out.trail, ['server', 'server']);
});

test('a non-retryable fault stops after one attempt', async () => {
  let calls = 0;
  const out = await withRetry(async () => { calls += 1; throw new Error('provider returned 401'); }, { wait: async () => {} });
  assert.equal(out.ok, false);
  assert.equal(calls, 1);
  assert.equal(out.fault.code, 'auth');
});

test('a kill switch stops the loop between attempts', async () => {
  let calls = 0;
  const out = await withRetry(async () => { calls += 1; throw new Error('provider returned 500'); }, { wait: async () => {}, shouldStop: () => calls >= 1 });
  assert.equal(calls, 1);
  assert.equal(out.ok, false);
  assert.equal(out.fault.code, 'server');
});

test('the provider retry-after wins, capped so a call cannot hang', async () => {
  const waits: number[] = [];
  const e: Error & { retryAfterMs?: number } = new Error('provider returned 429');
  e.retryAfterMs = 120000;
  await withRetry(async () => { throw e; }, { wait: async (ms) => { waits.push(ms); } });
  assert.deepEqual(waits, [15000, 15000]);
});
