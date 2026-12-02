import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { badRegistryUrl, brainChain, geminiModels, ladderFor, normalizeLadder, planBrain, planFor, slug } from '../api/_lib/brain.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};

test('ladder is normalized: known ids only, groq is a normal slot, no duplicates, max 10', () => {
  assert.deepEqual(normalizeLadder(['openai', 'groq', 'evil', 'openai', 'gemini'], ['openai', 'gemini', 'groq']), ['openai', 'groq', 'gemini']);
  assert.deepEqual(normalizeLadder('nope', ['openai']), []);
  const many = Array.from({ length: 12 }, (_, i) => 'p' + i);
  assert.equal(normalizeLadder(many, many).length, 10);
});

test('registry URL must be plain https', () => {
  assert.equal(badRegistryUrl('https://api.example.com/v1'), null);
  assert.ok(badRegistryUrl('http://api.example.com/v1'));
  assert.ok(badRegistryUrl('https://user:pw@api.example.com/v1'));
  assert.ok(badRegistryUrl('https://api.example.com:8443/v1'));
  assert.ok(badRegistryUrl('https://api.example.com/v1?key=1'));
  assert.ok(badRegistryUrl('not a url'));
  assert.equal(slug('My Provider!'), 'my-provider');
});

test('a registry provider plans real with its own URL, and every miss is explicit', async () => {
  const db = fakeDb();
  await db.collection('net_registry').insertOne({ _id: 'x-acme', name: 'Acme', baseUrl: 'https://api.acme.test/v1/', model: 'acme-1' });
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  // no key yet: logged fallback, not a silent one
  const p0 = await planFor(db, 'x-acme');
  assert.equal(p0.kind, 'groq');
  assert.match((p0 as any).fallback, /provider disabled/);
  await db.collection('net_policy').insertOne({ _id: 'x-acme', enabled: true, mode: 'real', allowedModels: [] });
  await db.collection('net_credentials').insertOne({ _id: 'x-acme', ...seal('x-acme', 'sk-test-12345678'), status: 'verified' });
  const p1 = await planFor(db, 'x-acme');
  assert.equal(p1.kind, 'real');
  assert.equal((p1 as any).url, 'https://api.acme.test/v1/chat/completions');
  assert.equal((p1 as any).model, 'acme-1');
  // kill switch stops it
  await db.collection('net_policy').updateOne({ _id: 'global' }, { $set: { killSwitch: { active: true } } });
  assert.equal((await planFor(db, 'x-acme', true)).kind, 'groq');
  assert.ok((await db.collection('net_audit').find({ type: 'ladder_skip' }).toArray()).length >= 1);
});

test('ladder keeps the user order (groq included) and leaves out the primary; planBrain accepts registry ids', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'ladder', order: ['openai', 'x-acme', 'groq'] });
  assert.deepEqual(await ladderFor(db, 'openai'), ['x-acme', 'groq']);
  assert.deepEqual(await brainChain(db, 'gemini'), ['gemini', 'openai', 'x-acme', 'groq']);
  await db.collection('net_registry').insertOne({ _id: 'x-acme', name: 'Acme', baseUrl: 'https://api.acme.test/v1', model: 'm' });
  await db.collection('net_policy').insertOne({ _id: 'brain', brain: 'x-acme' });
  await db.collection('net_policy').insertOne({ _id: 'x-acme', enabled: true });
  const p = await planBrain(db);
  assert.equal(p.kind, 'groq'); // no key saved: honest fallback, never simulated
  assert.equal(p.brain, 'x-acme');
});

test('the Gemini chain lists every model in order and never repeats one', () => {
  const m = geminiModels();
  assert.ok(m.length >= 3);
  assert.equal(new Set(m).size, m.length);
});

test('every provider except groq can be a brain; manus stays selectable', async () => {
  const { BRAINS } = await import('../api/_lib/brain.ts');
  for (const id of ['openai', 'gemini', 'openrouter', 'anthropic', 'manus']) assert.ok((BRAINS as readonly string[]).includes(id));
});
