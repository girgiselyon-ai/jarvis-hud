import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveKey, knownKeys, needsRotate, open, reseal, seal } from '../api/_lib/seal.js';

const K1 = 'a'.repeat(64);
const K2 = 'b'.repeat(64);

test('a sealed secret opens again and the AAD is enforced', () => {
  const rec = seal('openai', 'sk-test-123', deriveKey(K1));
  assert.equal(rec.v, 1);
  const keys = knownKeys({ JARVIS_MASTER_KEY: K1 });
  assert.equal(open(rec, 'openai', keys), 'sk-test-123');
  assert.throws(() => open(rec, 'anthropic', keys), /cannot open/);
});

test('a record with no version is treated as version 1 and still opens', () => {
  const legacy = seal('drive', 'refresh-token', deriveKey(K1), 1);
  delete (legacy as any).v;
  assert.equal(open(legacy, 'drive', knownKeys({ JARVIS_MASTER_KEY: K1 })), 'refresh-token');
});

test('after a rotation, old records still open through the previous key', () => {
  const oldRec = seal('openai', 'old-secret', deriveKey(K1), 1);
  const keys = knownKeys({ JARVIS_MASTER_KEY: K2, JARVIS_MASTER_KEY_VERSION: '2', JARVIS_MASTER_KEY_PREVIOUS: K1 });
  assert.deepEqual(keys.map((k) => k.version), [2, 1]);
  assert.equal(open(oldRec, 'openai', keys), 'old-secret');
  assert.equal(needsRotate(oldRec, 2), true);
});

test('re-sealing writes the new version and drops the old key dependency', () => {
  const oldRec = seal('openai', 'old-secret', deriveKey(K1), 1);
  const keys = knownKeys({ JARVIS_MASTER_KEY: K2, JARVIS_MASTER_KEY_VERSION: '2', JARVIS_MASTER_KEY_PREVIOUS: K1 });
  const fresh = reseal(oldRec, 'openai', open(oldRec, 'openai', keys), keys);
  assert.equal(fresh.v, 2);
  assert.equal(needsRotate(fresh, 2), false);
  assert.equal(open(fresh, 'openai', knownKeys({ JARVIS_MASTER_KEY: K2, JARVIS_MASTER_KEY_VERSION: '2' })), 'old-secret');
});

test('a record whose key is gone fails loudly instead of returning garbage', () => {
  const rec = seal('openai', 'x', deriveKey(K1), 1);
  assert.throws(() => open(rec, 'openai', knownKeys({ JARVIS_MASTER_KEY: K2 })), /cannot open/);
});

test('a short or missing master key is ignored rather than used', () => {
  assert.deepEqual(knownKeys({}), []);
  assert.deepEqual(knownKeys({ JARVIS_MASTER_KEY: 'short' }), []);
});
