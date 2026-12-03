import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { capabilityNote } from '../api/chat.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(40);

function seal(provider: string, secret: string) {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
async function connect(db: any, id: string, secret: string) {
  await db.collection('net_credentials').insertOne({ _id: id, ...seal(id, secret), last4: secret.slice(-4), status: 'verified' });
  await db.collection('net_policy').insertOne({ _id: id, enabled: true, mode: 'real' });
}

test('no image provider connected: the note says the chain is not ready instead of "cannot draw"', async () => {
  const db = fakeDb();
  const note = await capabilityNote(db);
  assert.match(note, /IMAGE GENERATION: the feature exists \(propose_image\) but no provider/);
  assert.match(note, /SETTINGS > PROVIDERS/);
  assert.doesNotMatch(note, /AVAILABLE right now/);
});

test('a ready chain provider makes image generation AVAILABLE with propose_image guidance', async () => {
  const db = fakeDb();
  await connect(db, 'cloudflare', `${'a'.repeat(32)}:${'t'.repeat(30)}`);
  const note = await capabilityNote(db);
  assert.match(note, /IMAGE GENERATION: AVAILABLE right now/);
  assert.match(note, /propose_image/);
  assert.match(note, /waiting for approval, never that it was made/);
  assert.match(note, /CAPABILITIES RIGHT NOW \(live/);
});

test('build capability is always advertised with start_build', async () => {
  const db = fakeDb();
  const note = await capabilityNote(db);
  assert.match(note, /PROJECT BUILDS: AVAILABLE anytime through the start_build tool/);
  assert.match(note, /start the run/);
});

test('video is reported as planned, honestly', async () => {
  const db = fakeDb();
  const note = await capabilityNote(db);
  assert.match(note, /VIDEO GENERATION: planned, not available yet/);
});
