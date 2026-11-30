import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordUsage, usageReport, resetUsage } from '../api/_lib/usage.ts';

const A = { ownerId: 'user-A' };
const B = { ownerId: 'user-B' };
const day = 24 * 60 * 60 * 1000;
const t0 = Date.UTC(2026, 10, 20);

test('nothing metered means nothing claimed', () => {
  resetUsage();
  const r = usageReport(A, { from: t0, to: t0 + day });
  assert.equal(r.metered, false);
  assert.equal(r.entries, 0);
  assert.equal(r.total.tokens, 0);
  assert.deepEqual(r.byAccount, []);
});

test('totals come only from metered entries, split by account, feature and project', () => {
  resetUsage();
  recordUsage(A, { provider: 'google', accountId: 'g1', feature: 'chat', tokensIn: 100, tokensOut: 40, costUsd: 0.01, at: t0 + 1000 });
  recordUsage(A, { provider: 'google', accountId: 'g1', feature: 'images', tokensIn: 0, tokensOut: 0, costUsd: 0.0336, at: t0 + 2000 });
  recordUsage(A, { provider: 'openai', accountId: 'o1', feature: 'chat', project: 'jarvis-hud', tokensIn: 300, tokensOut: 200, costUsd: 0.02, at: t0 + 3000 });
  recordUsage(A, { provider: 'openai', accountId: 'o1', feature: 'chat', tokensIn: 9999, tokensOut: 9999, costUsd: 9, at: t0 - 5 * day });
  const r = usageReport(A, { from: t0, to: t0 + day });
  assert.equal(r.metered, true);
  assert.equal(r.entries, 3);
  assert.equal(r.total.tokens, 640);
  assert.equal(r.total.costUsd, 0.0636);
  assert.deepEqual(r.byAccount.map((x) => [x.key, x.tokens]), [['o1', 500], ['g1', 140]]);
  assert.deepEqual(r.byFeature.map((x) => [x.key, x.tokens]), [['chat', 640], ['images', 0]]);
  assert.deepEqual(r.byProject.map((x) => [x.key, x.tokens]), [['jarvis-hud', 500], ['general', 140]]);
});

test('one user never sees another user usage', () => {
  resetUsage();
  recordUsage(A, { provider: 'google', accountId: 'g1', feature: 'chat', tokensIn: 10, tokensOut: 10, costUsd: 0, at: t0 });
  const b = usageReport(B, { from: 0, to: t0 + day });
  assert.equal(b.metered, false);
  assert.equal(b.entries, 0);
});

test('bad amounts are refused and never recorded', () => {
  resetUsage();
  assert.equal(recordUsage(A, { provider: 'google', accountId: 'g1', feature: 'chat', tokensIn: -1 }).ok, false);
  assert.equal(recordUsage(A, { provider: '', accountId: 'g1', feature: 'chat' }).ok, false);
  assert.equal(recordUsage(A, { provider: 'google', accountId: 'g1', feature: 'chat', costUsd: 'abc' }).ok, false);
  assert.equal(usageReport(A).entries, 0);
});
