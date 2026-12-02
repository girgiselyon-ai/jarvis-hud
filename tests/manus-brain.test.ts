/** Stage C Manus brain: task.create -> poll task.detail -> answer from task.listMessages, honestly labeled. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { manusAsk, manusCheck, manusSweep, manusVerify } from '../api/_lib/manus.js';
import { fakeDb } from './fakedb.js';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(40);
const realFetch = globalThis.fetch;
function seal(provider: string, secret: string) {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
async function connect(db: any) {
  await db.collection('net_credentials').insertOne({ _id: 'manus', ...seal('manus', 'manus-key-1'), last4: 'ey-1', status: 'verified' });
  await db.collection('net_policy').insertOne({ _id: 'manus', enabled: true });
}
function stub(routes: Record<string, (init: any) => { status?: number; body: any }>): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url); calls.push(u);
    const k = Object.keys(routes).find((x) => u.includes(x));
    if (!k) throw new Error('unexpected ' + u);
    const r = routes[k](init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return calls;
}
const restore = () => { globalThis.fetch = realFetch; };

test('manusVerify probes the documented task.list endpoint', async () => {
  const calls = stub({ 'task.list': () => ({ body: { ok: true, tasks: [] } }) });
  try {
    assert.equal(await manusVerify('k'), 'verified');
    assert.ok(calls.some((u) => u.includes('/v2/task.list')));
    assert.equal(await manusVerify('k'), 'verified');
  } finally { restore(); }
  stub({ 'task.list': () => ({ status: 401, body: {} }) });
  try { assert.equal(await manusVerify('bad'), 'failed'); } finally { restore(); }
});

test('a task that completes in time returns the assistant answer and closes the row', async () => {
  const db = fakeDb();
  await connect(db);
  let detailCalls = 0;
  stub({
    'task.create': () => ({ body: { ok: true, task_id: 't1', task_url: 'https://manus.im/app/t1' } }),
    'task.detail': () => { detailCalls++; return { body: { ok: true, task: { id: 't1', status: detailCalls >= 1 ? 'completed' : 'running', credit_usage: 3, task_url: 'https://manus.im/app/t1' } } }; },
    'task.listMessages': () => ({ body: { ok: true, messages: [{ assistant_message: { content: 'the manus answer' } }] } }),
  });
  try {
    const r = await manusAsk(db, 'summarize q3');
    assert.equal(r.status, 'done');
    assert.equal(r.text, 'the manus answer');
    assert.equal(r.creditUsage, 3);
    const row = await db.collection('manus_tasks').findOne({ _id: 't1' });
    assert.equal(row.status, 'done');
    const started = await db.collection('net_audit').find({ type: 'manus_task_started' }).toArray();
    assert.equal(started.length, 1);
  } finally { restore(); }
});

test('a failing task reports the error honestly', async () => {
  const db = fakeDb();
  await connect(db);
  stub({
    'task.create': () => ({ body: { ok: true, task_id: 't2', task_url: 'u' } }),
    'task.detail': () => ({ body: { ok: true, task: { id: 't2', status: 'error' } } }),
    'task.listMessages': () => ({ body: { ok: true, messages: [{ error_message: { content: 'out of credits' } }] } }),
  });
  try {
    const r = await manusAsk(db, 'do something');
    assert.equal(r.status, 'failed');
    assert.match(r.error ?? '', /out of credits/);
    assert.equal((await db.collection('manus_tasks').findOne({ _id: 't2' })).status, 'failed');
  } finally { restore(); }
});

test('manusSweep reports a previously running task that has now finished', async () => {
  const db = fakeDb();
  await connect(db);
  await db.collection('manus_tasks').insertOne({ _id: 'old1', prompt: 'old task', status: 'running', taskUrl: 'u', createdAt: 'x' });
  stub({
    'task.detail': () => ({ body: { ok: true, task: { id: 'old1', status: 'completed', credit_usage: 1 } } }),
    'task.listMessages': () => ({ body: { ok: true, messages: [{ assistant_message: { content: 'old task result text' } }] } }),
  });
  try {
    const notes = await manusSweep(db);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /old1 finished: old task result text/);
  } finally { restore(); }
});

test('no key: honest failure without any network call', async () => {
  const db = fakeDb();
  globalThis.fetch = (async () => { throw new Error('should not be called'); }) as any;
  try {
    const r = await manusAsk(db, 'hi');
    assert.equal(r.status, 'failed');
    assert.match(r.error ?? '', /no Manus key/);
  } finally { restore(); }
});
