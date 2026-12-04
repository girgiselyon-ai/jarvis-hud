import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { readGlobalPolicy, readPolicies, readProviderPolicy } from '../api/_lib/data/policy.js';

test('a valid policy row is read through the layer unchanged', async () => {
  const db = fakeDb() as any;
  await db.collection('net_policy').insertOne({ _id: 'global', enabled: true, monthlySpendLimitUsd: 0, killSwitch: { active: false, at: null, reason: '' } });
  const g = await readGlobalPolicy(db);
  assert.equal(g?.enabled, true);
  assert.equal(g?.monthlySpendLimitUsd, 0);
});

test('a broken row is still returned, and the problem is written to the audit instead of stopping the read', async () => {
  const db = fakeDb() as any;
  await db.collection('net_policy').insertOne({ _id: 'gemini', monthlySpendLimitUsd: -5 });
  const p = await readProviderPolicy(db, 'gemini');
  assert.equal(p?.monthlySpendLimitUsd, -5, 'the row comes back as it is');
  const rows = (await db.collection('net_audit').find({}).toArray()) as Array<Record<string, any>>;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, 'policy_contract');
  assert.equal(rows[0].target, 'gemini');
  assert.match(String(rows[0].detail), /monthlySpendLimitUsd/);
});

test('a missing row is null, and both policies come back in one call', async () => {
  const db = fakeDb() as any;
  assert.equal(await readGlobalPolicy(db), null);
  await db.collection('net_policy').insertOne({ _id: 'global', enabled: true });
  await db.collection('net_policy').insertOne({ _id: 'openai', enabled: false });
  const both = await readPolicies(db, 'openai');
  assert.equal(both.global?.enabled, true);
  assert.equal(both.policy?.enabled, false);
});
