import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { tgDecide, tgInbound, tgInbox, tgSecretOk, tgSend, tgStatus } from '../api/_lib/telegram.ts';

const KEYS = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_WEBHOOK_SECRET'];
const setEnv = (o: Record<string, string | undefined>) => {
  for (const k of KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(o)) if (v !== undefined) process.env[k] = v;
};
const audits = async (db: any) => (await db.collection('net_audit').find({}).toArray()).map((x: any) => x.type);
const okFetch = (calls: string[]) => async (url: string) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };

test('with no token Telegram is OFF and says why, never pretending', () => {
  setEnv({});
  const st = tgStatus();
  assert.equal(st.mode, 'OFF');
  assert.equal(st.chat, 'missing');
  assert.match(st.reason, /no Telegram bot token/);
  setEnv({ TELEGRAM_BOT_TOKEN: 't' });
  const half = tgStatus();
  assert.equal(half.mode, 'OFF');
  assert.match(half.reason, /TELEGRAM_CHAT_ID is missing/);
  setEnv({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '42', TELEGRAM_WEBHOOK_SECRET: 's' });
  assert.equal(tgStatus().mode, 'LIVE');
  setEnv({});
});

test('sending while OFF makes no network call at all and records it', async () => {
  setEnv({});
  const db = fakeDb();
  const calls: string[] = [];
  const r: any = await tgSend(db, 'hello', okFetch(calls));
  assert.equal(r.ok, false);
  assert.equal(r.mode, 'OFF');
  assert.equal(calls.length, 0, 'nothing left the machine');
  assert.ok((await audits(db)).includes('tg_mock'));
});

test('a live send goes to the bot API, and a secret-looking message is blocked before it leaves', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42' });
  const db = fakeDb();
  const calls: string[] = [];
  const good: any = await tgSend(db, 'build finished', okFetch(calls));
  assert.equal(good.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\/bottok\/sendMessage$/);
  const blocked: any = await tgSend(db, 'my key is sk-abcdefghijklmnopqrstuvwxyz123456', okFetch(calls));
  assert.equal(blocked.ok, false);
  assert.match(String(blocked.error), /DLP/);
  assert.equal(calls.length, 1, 'the blocked text never reached Telegram');
  setEnv({});
});

test('only the secret header Telegram sends proves a webhook call is really Telegram', () => {
  setEnv({ TELEGRAM_WEBHOOK_SECRET: 'abc123' });
  assert.equal(tgSecretOk('abc123'), true);
  assert.equal(tgSecretOk('abc124'), false);
  assert.equal(tgSecretOk(''), false);
  assert.equal(tgSecretOk(undefined), false);
  setEnv({});
  assert.equal(tgSecretOk(''), false, 'no configured secret means nothing is trusted');
});

test('a message without the right secret, or from another chat, is recorded and does nothing', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42', TELEGRAM_WEBHOOK_SECRET: 's3' });
  const db = fakeDb();
  const bad: any = await tgInbound(db, { message: { chat: { id: 42 }, text: 'do something' } }, 'wrong', okFetch([]));
  assert.equal(bad.ok, false);
  const other: any = await tgInbound(db, { message: { chat: { id: 99 }, text: 'do something' } }, 's3', okFetch([]));
  assert.match(String(other.ignored), /unknown chat/);
  assert.equal((await db.collection('tg_inbox').find({}).toArray()).length, 0, 'nothing was stored from a rejected chat');
  const types = await audits(db);
  assert.ok(types.filter((t: string) => t === 'tg_rejected').length >= 2);
  setEnv({});
});

test('a message from your own chat is stored as data and waits for approval', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42', TELEGRAM_WEBHOOK_SECRET: 's3' });
  const db = fakeDb();
  const r: any = await tgInbound(db, { message: { chat: { id: 42 }, text: 'summarise my week' } }, 's3', okFetch([]));
  assert.equal(r.ok, true);
  const box: any = await tgInbox(db);
  assert.equal(box.items.length, 1);
  assert.equal(box.items[0].status, 'waiting_approval');
  assert.equal(box.items[0].text, 'summarise my week');
  assert.ok((await audits(db)).includes('tg_received'));
  setEnv({});
});

test('approving a message creates a task with its text; declining runs nothing; a second decision is refused', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42', TELEGRAM_WEBHOOK_SECRET: 's3' });
  const db = fakeDb();
  await tgInbound(db, { message: { chat: { id: 42 }, text: 'draft the quote' } }, 's3', okFetch([]));
  const box: any = await tgInbox(db);
  const id = box.items[0].id;
  const a: any = await tgDecide(db, id, true);
  assert.equal(a.ok, true);
  assert.equal(a.status, 'approved');
  assert.ok(a.taskId, 'a task id came back');
  const tasks = await db.collection('tasks').find({}).toArray();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].goal, 'draft the quote');
  assert.equal((await tgDecide(db, id, false)).ok, false, 'it is already decided');

  await tgInbound(db, { message: { chat: { id: 42 }, text: 'second' } }, 's3', okFetch([]));
  const box2: any = await tgInbox(db);
  const d: any = await tgDecide(db, box2.items[0].id, false);
  assert.equal(d.status, 'rejected');
  assert.equal((await db.collection('tasks').find({}).toArray()).length, 1, 'declining created no task');
  setEnv({});
});
