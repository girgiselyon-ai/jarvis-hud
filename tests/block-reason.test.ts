import test from 'node:test';
import assert from 'node:assert/strict';
import { providerBlockReason } from '../api/_lib/block-reason.js';

const cred = { last4: '1234', status: 'ok' };
const pol = { enabled: true, privacyPolicyAccepted: true, pricingKnown: true, monthlySpendLimitUsd: 5 };
const global = { networkEnabled: true, killSwitch: { active: false }, paidExecutionRequiresApproval: true };

test('a ready provider has no block reason', () => {
  assert.equal(providerBlockReason({ provider: 'openai', credential: cred, policy: pol, global, spentMonth: 0.5 }), '');
});

test('each stop is written out in its own sentence', () => {
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: pol, global: { ...global, killSwitch: { active: true } } }), /kill switch/i);
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: pol, global: { ...global, networkEnabled: false } }), /network is off/i);
  assert.match(providerBlockReason({ provider: 'openai', credential: null, policy: pol, global }), /No openai key is saved/);
  assert.match(providerBlockReason({ provider: 'openai', credential: { ...cred, status: 'failed', verifyNote: '401' }, policy: pol, global }), /failed its last check: 401/);
  assert.match(providerBlockReason({ provider: 'manus', credential: cred, policy: pol, global }), /not a chat model/);
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: { ...pol, enabled: false }, global }), /turned off/);
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: { ...pol, privacyPolicyAccepted: false }, global }), /privacy policy/);
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: { ...pol, monthlySpendLimitUsd: 0 }, global }), /monthly limit of \$0/);
});

test('a provider over its monthly limit says how much it has used', () => {
  const reason = providerBlockReason({ provider: 'openai', credential: cred, policy: { ...pol, monthlySpendLimitUsd: 2 }, global, spentMonth: 2.5 });
  assert.match(reason, /used \$2\.5000 of its \$2\.00 monthly limit/);
});

test('an unpriced provider says it will wait for approval, and says nothing when approval is off', () => {
  const unpriced = { ...pol, pricingKnown: false };
  assert.match(providerBlockReason({ provider: 'openai', credential: cred, policy: unpriced, global }), /waits for your approval/);
  assert.equal(providerBlockReason({ provider: 'openai', credential: cred, policy: unpriced, global: { ...global, paidExecutionRequiresApproval: false } }), '');
});
