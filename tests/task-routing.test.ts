import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { TASK_STRENGTHS, providersWith } from '../api/_lib/provider-records.ts';
import { taskRoutedPlan } from '../api/_lib/brain.ts';

test('stage 3.5: strengths are declared only for brain-live companies, and each strong provider is pickable', () => {
  const brains = providersWith('brain');
  for (const id of Object.keys(TASK_STRENGTHS)) assert.ok(brains.includes(id), `${id} declares strengths but is not brain-live`);
  assert.deepEqual(TASK_STRENGTHS['groq'], ['quick']);
  assert.ok(TASK_STRENGTHS['anthropic']!.includes('writing'));
  assert.ok(!TASK_STRENGTHS['manus']);
});

/** Encrypt a fake key exactly like the network layer does, so planFor can open it. */
function saveKey(master: string) {
  const key = crypto.scryptSync(master, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('openai'));
  const ct = Buffer.concat([c.update('sk-test', 'utf8'), c.final()]);
  return { _id: 'openai', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64'), last4: 'test', status: 'verified' };
}

test('stage 3.5: a quick task routes to Groq even when another brain is selected and enabled', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'mock' }); // legacy mode value, ignored since stage 8
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'groq'] });
  const tr = await taskRoutedPlan(db, 'quick');
  assert.ok(tr, 'expected a quick-task pick');
  assert.equal(tr!.plan.kind, 'groq');
  assert.match(tr!.note, /task routing: quick -> Groq/);
});

test('stage 3.5: a code task prefers the first enabled strong provider in ORDER (real key verified)', async () => {
  const old = process.env.JARVIS_MASTER_KEY;
  process.env.JARVIS_MASTER_KEY = 'test-master-key-with-32-plus-characters!!';
  try {
    const db = fakeDb();
    await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true });
    await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
    await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true, mode: 'real', allowedModels: [] });
    await db.collection('net_credentials').insertOne(saveKey(process.env.JARVIS_MASTER_KEY));
    await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['groq', 'openai'] });
    const tr = await taskRoutedPlan(db, 'code');
    assert.ok(tr, 'expected a code-task pick');
    assert.equal(tr!.plan.kind, 'real');
    assert.equal(tr!.plan.brain, 'openai');
    assert.match(tr!.note, /code -> OpenAI/);
    // a quick task keeps Groq (it is the declared quick base and already first)
    const tr2 = await taskRoutedPlan(db, 'quick');
    assert.ok(tr2);
    assert.equal(tr2!.plan.kind, 'groq');
  } finally {
    if (old === undefined) delete process.env.JARVIS_MASTER_KEY; else process.env.JARVIS_MASTER_KEY = old;
  }
});

test('stage 3.5: nothing strong enabled means no reroute (the ordinary selection and ladder apply)', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'gemini' });
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real' }); // no key saved: not runnable
  assert.equal(await taskRoutedPlan(db, 'writing'), null); // nobody declared strong at writing is enabled+runnable
  const db2 = fakeDb();
  await db2.collection('net_policy').insertOne({ _id: 'brain', brain: 'openai' });
  await db2.collection('net_policy').insertOne({ _id: 'openai', enabled: false, mode: 'real' });
  assert.equal(await taskRoutedPlan(db2, 'code'), null);
});

test('stage 8: a strong provider without a key falls back to Groq, never simulated', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'anthropic' });
  await db.collection('net_policy').insertOne({ _id: 'anthropic', enabled: true, mode: 'mock' }); // legacy mode value, treated as real
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['anthropic'] });
  const tr = await taskRoutedPlan(db, 'writing');
  assert.ok(tr, 'strength pick still happens');
  assert.equal(tr!.plan.kind, 'groq'); // no key: honest fallback, not a simulated reply
});

/** Same encryption as saveKey above, but for any provider id. */
function saveKeyFor(master: string, provider: string, secret: string) {
  const key = crypto.scryptSync(master, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { _id: provider, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64'), last4: secret.slice(-4), status: 'verified' };
}

test('stage C3: analysis/code prefer the higher declared quality among enabled strength matches; ties and other types keep ORDER', async () => {
  const old = process.env.JARVIS_MASTER_KEY;
  process.env.JARVIS_MASTER_KEY = 'test-master-key-with-32-plus-characters!!';
  try {
    const db = fakeDb();
    await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true });
    await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'groq' });
    await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real', allowedModels: [] });
    await db.collection('net_policy').insertOne({ _id: 'openai', enabled: true, mode: 'real', allowedModels: [] });
    await db.collection('net_credentials').insertOne(saveKeyFor(process.env.JARVIS_MASTER_KEY, 'gemini', 'AIza-test'));
    await db.collection('net_credentials').insertOne(saveKeyFor(process.env.JARVIS_MASTER_KEY, 'openai', 'sk-test'));
    // gemini first in ORDER, but openai outranks it on declared quality for code
    await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['gemini', 'openai', 'groq'] });
    const code = await taskRoutedPlan(db, 'code');
    assert.ok(code);
    assert.equal(code!.plan.brain, 'openai');
    assert.match(code!.note, /code -> OpenAI \(quality 5\/5, cloud\)/);
    // analysis: gemini 4 vs openai 5 -> openai again
    const an = await taskRoutedPlan(db, 'analysis');
    assert.ok(an);
    assert.equal(an!.plan.brain, 'openai');
    // quick is not quality-routed: Groq stays the pick even at a lower score
    const quick = await taskRoutedPlan(db, 'quick');
    assert.ok(quick);
    assert.equal(quick!.plan.kind, 'groq');
    assert.match(quick!.note, /quick -> Groq \(quality 3\/5, cloud\)/);
  } finally {
    if (old === undefined) delete process.env.JARVIS_MASTER_KEY; else process.env.JARVIS_MASTER_KEY = old;
  }
});
