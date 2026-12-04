import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { deriveKey, seal } from '../api/_lib/seal.js';
import { rotateOnce, rotateSecrets, verifyRotation } from '../api/_lib/rotate.js';

const K1 = 'a'.repeat(64);
const K2 = 'b'.repeat(64);

async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

async function seed() {
  const db = fakeDb() as any;
  const k1 = deriveKey(K1);
  await db.collection('net_credentials').insertOne({ _id: 'openai', ...seal('openai', 'sk-live-1', k1) });
  await db.collection('gw_conn').insertOne({ _id: 'main', ...seal('gworkspace', 'refresh-1', k1), email: 'a@b.c' });
  await db.collection('gw_products').insertOne({ _id: 'sheets', ...seal('gworkspace', 'refresh-2', k1) });
  return db;
}

test('a rotation refuses to run while only one key is configured', async () => {
  const db = await seed();
  const r = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: undefined }, () => rotateSecrets(db, { apply: true }));
  assert.equal(r.ok, false);
  assert.match(String(r.error), /second key/);
  assert.equal(r.records.length, 0);
});

test('a dry run reports what is still on the old key and writes nothing', async () => {
  const db = await seed();
  const r = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => verifyRotation(db));
  assert.equal(r.records.length, 3);
  assert.ok(r.records.every((x) => x.open));
  assert.ok(r.records.every((x) => x.strictNewest === false), 'nothing is on the new key yet');
  assert.equal(r.ok, false);
});

test('apply re-seals every secret, keeps the old seal, and the new key alone then opens them', async () => {
  const db = await seed();
  const applied = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateSecrets(db, { apply: true }));
  assert.equal(applied.ok, true);
  assert.ok(applied.records.every((x) => x.resealed && x.strictNewest && x.hasPrev));
  const openai = await db.collection('net_credentials').findOne({ _id: 'openai' });
  assert.ok(openai.prev, 'the old seal is kept beside the new one');
  // Now switch the primary: only the new key exists in the environment.
  const after = await withEnv({ JARVIS_MASTER_KEY: K2, JARVIS_MASTER_KEY_NEXT: undefined, JARVIS_MASTER_KEY_VERSION: undefined }, () => verifyRotation(db));
  assert.equal(after.ok, true);
  assert.ok(after.records.every((x) => x.strictNewest));
});

test('one record that cannot open stops the rotation before anything is written', async () => {
  const db = await seed();
  await db.collection('drive_conn').insertOne({ _id: 'main', iv: 'AAAA', tag: 'AAAA', ct: 'AAAA' });
  const before = await db.collection('gw_conn').findOne({ _id: 'main' });
  const r = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateSecrets(db, { apply: true }));
  assert.equal(r.stopped, true);
  assert.equal(r.ok, false);
  const after = await db.collection('gw_conn').findOne({ _id: 'main' });
  assert.equal(after.ct, before.ct, 'nothing was re-sealed');
  assert.equal(after.prev, undefined);
});

test('a second rotation recognises records already on the new key and skips them', async () => {
  const db = await seed();
  await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateSecrets(db, { apply: true }));
  const first = await db.collection('net_credentials').findOne({ _id: 'openai' });
  const again = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateSecrets(db, { apply: true }));
  assert.equal(again.ok, true);
  assert.ok(again.records.every((r) => r.resealed === false), 'nothing was re-sealed a second time');
  const second = await db.collection('net_credentials').findOne({ _id: 'openai' });
  assert.equal(second.ct, first.ct, 'the seal did not move');
  assert.equal(second.prev.ct, first.prev.ct, 'the old seal is still the old key, not itself');
});

test('the rotation runs once per key version and records its result in the store', async () => {
  const db = await seed();
  const first = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateOnce(db));
  assert.equal(first.ran, true);
  assert.equal(first.report?.ok, true);
  const flag = await db.collection('settings').findOne({ _id: 'key_rotation' });
  assert.equal(flag.ok, true);
  assert.equal(flag.version, 2);
  const second = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateOnce(db));
  assert.equal(second.ran, false);
  assert.match(String(second.reason), /already on v2/);
});

test('a missing flag is read as not-rotated and the strict verify still runs first', async () => {
  const db = await seed();
  await db.collection('drive_conn').insertOne({ _id: 'main', iv: 'AAAA', tag: 'AAAA', ct: 'AAAA' });
  const r = await withEnv({ JARVIS_MASTER_KEY: K1, JARVIS_MASTER_KEY_NEXT: K2 }, () => rotateOnce(db));
  assert.equal(r.ran, true);
  assert.equal(r.report?.stopped, true);
  const flag = await db.collection('settings').findOne({ _id: 'key_rotation' });
  assert.equal(flag.ok, false, 'a failed rotation is recorded as not ok');
  assert.equal(flag.version, 2);
});
