import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
process.env.GOOGLE_CLIENT_ID = 'cid';
process.env.GOOGLE_CLIENT_SECRET = 'csecret';

import { GW_ACTIONS, GW_SCOPES, decideGwAction, gwConfigured, gwHash, gwRedirectUri, gwStart, gwStatus, listGwActions, queueGwAction } from '../api/_lib/gworkspace';
import { fakeDb } from './fakedb';

const calls: string[] = [];
const b64u = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const jsonRes = (x: any, status = 200) => ({ ok: status < 300, status, json: async () => x, text: async () => JSON.stringify(x), headers: { get: () => null } }) as any;

before(() => {
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    calls.push(`${String(init?.method ?? 'GET')} ${u}`);
    if (u.startsWith('https://oauth2.googleapis.com/token')) return jsonRes({ access_token: 'at-1' });
    if (u.includes('/messages/send')) return jsonRes({ id: 'sent-1' });
    if (u.endsWith('/trash')) return jsonRes({ id: 'm1' });
    if (u.includes('format=metadata')) return jsonRes({ id: 'm1', payload: { headers: [{ name: 'From', value: 'sam@example.com' }, { name: 'To', value: 'me@example.com' }, { name: 'Subject', value: 'dinner' }, { name: 'Date', value: 'Tue' }] } });
    if (u.includes('format=full')) return jsonRes({ id: 'm1', payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'sam@example.com' }, { name: 'Subject', value: 'hello there' }], body: { data: b64u('plain body text') } } });
    if (u.includes('/messages?')) return jsonRes({ messages: [{ id: 'm1' }] });
    if (u.includes('/calendars/primary/events/') && String(init?.method) === 'DELETE') return jsonRes({}, 204);
    if (u.includes('/calendars/primary/events/')) return jsonRes({ id: 'e1', summary: 'dentist', start: { dateTime: '2026-12-02T10:00:00Z' }, end: { dateTime: '2026-12-02T11:00:00Z' } });
    if (u.includes('/calendars/primary/events?') && String(init?.method) === 'POST') return jsonRes({ id: 'e1' });
    if (u.includes('/calendars/primary/events?')) return jsonRes({ items: [{ id: 'e1', summary: 'dentist', start: { dateTime: '2026-12-02T10:00:00Z' }, end: { dateTime: '2026-12-02T11:00:00Z' } }] });
    throw new Error('unexpected fetch ' + u);
  }) as any;
});

const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY, 'jarvis-net-v1', 32);
function sealRec(secret: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('gworkspace'));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
async function connectedDb() {
  const db = fakeDb();
  await db.collection('gw_conn').insertOne({ _id: 'main', ...sealRec('rt-1'), email: 'me@example.com', scopes: GW_SCOPES.join(' '), since: 'now' });
  return db;
}

test('requests exactly the four approved scopes, nothing else', async () => {
  assert.deepEqual([...GW_SCOPES].sort(), [
    'https://www.googleapis.com/auth/calendar.events.owned',
    'https://www.googleapis.com/auth/gmail.modify',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.send',
  ]);
  assert.equal(new Set(GW_SCOPES).size, 4);
  assert.ok(!GW_SCOPES.some((s) => s.includes('mail.google.com') && !s.includes('gmail.')));
  const db = fakeDb();
  const r = await gwStart(db, 'x.vercel.app');
  assert.equal(r.ok, true);
  const url = new URL((r as any).url);
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  const asked = (url.searchParams.get('scope') ?? '').split(' ').sort();
  assert.deepEqual(asked, [...GW_SCOPES].sort());
  assert.equal(gwRedirectUri('h.app'), 'https://h.app/oauth/workspace');
});

test('there is no permanent email delete action, trash only', async () => {
  assert.equal('gmail_delete' in GW_ACTIONS, false);
  const db = await connectedDb();
  const r = await queueGwAction(db, 'gmail_delete', { messageId: 'abcdefghij' }, 'user');
  assert.equal(r.ok, false);
  assert.match((r as any).error, /trash only/);
});

test('hash binds id, type, recipient and body', () => {
  const base = { to: ['a@b.c'], subject: 's', body: 'hello' };
  const h = gwHash('gwa-1', 'gmail_send', base);
  assert.equal(h, gwHash('gwa-1', 'gmail_send', { ...base }));
  assert.notEqual(h, gwHash('gwa-1', 'gmail_send', { ...base, to: ['x@y.z'] }));
  assert.notEqual(h, gwHash('gwa-1', 'gmail_send', { ...base, body: 'hellp' }));
  assert.notEqual(h, gwHash('gwa-2', 'gmail_send', base));
  assert.notEqual(h, gwHash('gwa-1', 'gmail_trash', { messageId: 'abcdef' }));
});

test('validation rejects header injection, bad ids and bad times', async () => {
  const db = await connectedDb();
  assert.equal((await queueGwAction(db, 'gmail_send', { to: ['a@b.c\nBcc: x@y.z'], subject: 's', body: 'b' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'gmail_send', { to: ['a@b.c'], subject: 's\r\nX: y', body: 'b' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'gmail_send', { to: ['not-an-email'], subject: 's', body: 'b' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'gmail_send', { to: ['a@b.c'], subject: 's', body: ' ' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'gmail_trash', { messageId: 'no' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'cal_create', { summary: 'x', start: '2026-12-02T11:00:00Z', end: '2026-12-02T10:00:00Z' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'cal_create', { summary: 'x', start: '2026-12-02', end: '2026-12-03' }, 'user')).ok, false);
  assert.equal((await queueGwAction(db, 'cal_update', { eventId: 'evt_abcde12345' }, 'user')).ok, false);
});

test('an identical pending proposal is returned, not duplicated', async () => {
  const db = await connectedDb();
  const first = await queueGwAction(db, 'gmail_list', { query: '', max: 5 }, 'model');
  assert.equal(first.ok, true);
  const second = await queueGwAction(db, 'gmail_list', { query: '', max: 5 }, 'model');
  assert.equal(second.ok, true);
  assert.equal((second as any).id, (first as any).id);
  assert.equal((second as any).deduped, true);
  // different args are a different proposal
  const other = await queueGwAction(db, 'gmail_list', { query: '', max: 10 }, 'model');
  assert.equal(other.ok, true);
  assert.notEqual((other as any).id, (first as any).id);
  const pending = (await listGwActions(db)).filter((x: any) => x.status === 'pending_approval');
  assert.equal(pending.length, 2);
});

test('not connected means nothing is queued', async () => {
  const db = fakeDb();
  const r = await queueGwAction(db, 'gmail_list', {}, 'user');
  assert.equal(r.ok, false);
  assert.match((r as any).error, /not connected/);
});

test('send runs only after hash-bound approval, and only once', async () => {
  const db = await connectedDb();
  const q = await queueGwAction(db, 'gmail_send', { to: ['sam@example.com'], subject: 'dinner', body: 'see you at 8' }, 'user');
  assert.equal(q.ok, true);
  const id = (q as any).id;
  const stored = (await listGwActions(db)).find((x: any) => x.id === id);
  assert.equal(stored.status, 'pending_approval');
  assert.equal(stored.labels.send.to[0], 'sam@example.com');
  assert.equal(stored.labels.send.bodySha256, crypto.createHash('sha256').update('see you at 8').digest('hex').slice(0, 16));
  const bad = await decideGwAction(db, id, true, 'deadbeef');
  assert.equal(bad.ok, false);
  const before = calls.filter((c) => c.includes('/messages/send')).length;
  const d = await decideGwAction(db, id, true, stored.hash);
  assert.equal(d.ok, true);
  assert.equal(calls.filter((c) => c.includes('/messages/send')).length, before + 1);
  const again = await decideGwAction(db, id, true, stored.hash);
  assert.equal(again.ok, false);
});

test('trash names the exact email at queue time and only ever calls trash', async () => {
  const db = await connectedDb();
  const q = await queueGwAction(db, 'gmail_trash', { messageId: 'abcdef0123456789' }, 'user');
  assert.equal(q.ok, true);
  const stored = (await listGwActions(db)).find((x: any) => x.id === (q as any).id);
  assert.equal(stored.labels.message.subject, 'dinner');
  assert.equal(stored.labels.message.from, 'sam@example.com');
  const d = await decideGwAction(db, (q as any).id, true, stored.hash);
  assert.equal(d.ok, true);
  assert.ok(calls.some((c) => c.endsWith('/trash')));
  assert.ok(!calls.some((c) => c.includes('batchDelete') || /\.delete/.test(c) || c.includes('messages.delete')));
});

test('read lists and reads only through the approval queue', async () => {
  const db = await connectedDb();
  const l = await queueGwAction(db, 'gmail_list', { query: 'dinner', max: 5 }, 'user');
  assert.equal(l.ok, true);
  const ls = (await listGwActions(db)).find((x: any) => x.id === (l as any).id);
  const dl = await decideGwAction(db, (l as any).id, true, ls.hash);
  assert.equal(dl.ok, true);
  assert.equal((dl as any).data.messages[0].subject, 'dinner');
  const r = await queueGwAction(db, 'gmail_read', { messageId: 'abcdef0123456789' }, 'user');
  const rs = (await listGwActions(db)).find((x: any) => x.id === (r as any).id);
  const dr = await decideGwAction(db, (r as any).id, true, rs.hash);
  assert.equal(dr.ok, true);
  assert.match((dr as any).data.body, /plain body text/);
});

test('calendar create/update/delete are approval-gated and hit the primary calendar only', async () => {
  const db = await connectedDb();
  const c = await queueGwAction(db, 'cal_create', { summary: 'dentist', start: '2026-12-02T10:00:00+02:00', end: '2026-12-02T11:00:00+02:00' }, 'user');
  assert.equal(c.ok, true);
  const cs = (await listGwActions(db)).find((x: any) => x.id === (c as any).id);
  const dc = await decideGwAction(db, (c as any).id, true, cs.hash);
  assert.equal(dc.ok, true);
  const d = await queueGwAction(db, 'cal_delete', { eventId: 'evt_abcde12345' }, 'user');
  assert.equal(d.ok, true);
  const ds = (await listGwActions(db)).find((x: any) => x.id === (d as any).id);
  assert.equal(ds.labels.event.summary, 'dentist');
  const dd = await decideGwAction(db, (d as any).id, true, ds.hash);
  assert.equal(dd.ok, true);
  assert.ok(calls.every((x) => !x.includes('/calendars/') || x.includes('/calendars/primary')));
});

test('rejection records and runs nothing', async () => {
  const db = await connectedDb();
  const q = await queueGwAction(db, 'gmail_send', { to: ['sam@example.com'], subject: 'hi', body: 'nope' }, 'user');
  const stored = (await listGwActions(db)).find((x: any) => x.id === (q as any).id);
  const before = calls.filter((c) => c.includes('/messages/send')).length;
  const d = await decideGwAction(db, (q as any).id, false, stored.hash);
  assert.equal(d.ok, true);
  assert.equal(calls.filter((c) => c.includes('/messages/send')).length, before);
  const again = await decideGwAction(db, (q as any).id, true, stored.hash);
  assert.equal(again.ok, false);
});

test('status reports live connection and scopes without exposing secrets', async () => {
  const db = await connectedDb();
  const s = await gwStatus(db);
  assert.equal(s.connected, true);
  assert.equal(s.mode, 'live');
  assert.equal(s.email, 'me@example.com');
  assert.ok(!JSON.stringify(s).includes('rt-1'));
  assert.equal(gwConfigured(), true);
});

test('a Google error is reported with its status and reason, never shown as an empty inbox', async () => {
  const db = await connectedDb();
  const q = await queueGwAction(db, 'gmail_list', { query: 'x', max: 3 }, 'user');
  assert.equal(q.ok, true);
  const id = (q as any).id;
  const hash = (await listGwActions(db)).find((x: any) => x.id === id).hash;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (u.startsWith('https://oauth2.googleapis.com/token')) return jsonRes({ access_token: 'at-1' });
    if (u.includes('/messages?')) return jsonRes({ error: { message: 'Gmail API has not been used in project 1 before or it is disabled.' } }, 403);
    return real(url, init);
  }) as any;
  try {
    const r = await decideGwAction(db, id, true, hash);
    assert.equal(r.ok, false);
    assert.match((r as any).error, /Gmail said 403: Gmail API has not been used/);
  } finally { globalThis.fetch = real; }
});

import { runGwNow, modelViewOf, isImportantMail, gwWatchTick, saveWatch, GW_STANDING } from '../api/_lib/gworkspace';

test('standing actions run without approval; send, trash and delete never do', async () => {
  const db = await connectedDb();
  const ok = await runGwNow(db, 'cal_list', {}, 'model');
  assert.equal(ok.ok, true);
  assert.match(ok.modelText ?? '', /UNTRUSTED CALENDAR CONTENT/);
  for (const t of ['gmail_send', 'gmail_trash', 'cal_delete']) {
    assert.equal(GW_STANDING.includes(t), false);
    const r = await runGwNow(db, t, { to: 'a@b.co', subject: 's', body: 'b', messageId: 'abcdefghij', eventId: 'abcdefghij' }, 'model');
    assert.equal(r.ok, false);
    assert.match(r.result, /approval/);
  }
});

test('mail content shown to the model is labelled untrusted and secrets are withheld', () => {
  const t = modelViewOf('gmail_read', 'email read', { body: 'hello password: hunter22abc', subject: 's' });
  assert.match(t, /UNTRUSTED EMAIL CONTENT/);
  assert.match(t, /withheld/);
  assert.doesNotMatch(t, /hunter22abc/);
});

test('default importance: a real person writing to me counts, newsletters and bots do not', () => {
  const w = { importantSenders: [], keywords: [] };
  const h = (x: Record<string, string> = {}) => x;
  assert.equal(isImportantMail({ from: 'Sam <sam@example.com>', to: 'me@example.com', subject: 'hi', headers: h() }, 'me@example.com', w), true);
  assert.equal(isImportantMail({ from: 'noreply@shop.com', to: 'me@example.com', subject: 'x', headers: h() }, 'me@example.com', w), false);
  assert.equal(isImportantMail({ from: 'Sam <sam@example.com>', to: 'me@example.com', subject: 'x', headers: h({ 'list-unsubscribe': '<x>' }) }, 'me@example.com', w), false);
  assert.equal(isImportantMail({ from: 'boss@corp.com', to: 'list@corp.com', subject: 'x', headers: h() }, 'me@example.com', { importantSenders: ['boss@corp.com'], keywords: [] }), true);
  assert.equal(isImportantMail({ from: 'sam@example.com', to: 'other@x.com', subject: 'x', headers: h() }, 'me@example.com', w), false);
});

test('watch tick makes one calendar reminder per timed event and never twice', async () => {
  const db = await connectedDb();
  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    if (u.includes('/calendars/primary/events?') && !init?.method) return jsonRes({ items: [{ id: 'ev1', summary: 'Dentist', start: { dateTime: soon }, status: 'confirmed' }, { id: 'ev2', summary: 'All day', start: { date: '2026-12-02' } }] });
    if (u.includes('/messages?')) return jsonRes({ messages: [] });
    return (real as any)(url, init);
  }) as any;
  try {
    const a: any = await gwWatchTick(db);
    assert.equal(a.events, 1);
    const b: any = await gwWatchTick(db);
    assert.equal(b.events, 0);
    const rows = await db.collection('reminders').find({}).toArray();
    assert.equal(rows.length, 1);
    assert.match(rows[0].text, /Dentist/);
    await saveWatch(db, { enabled: false });
    assert.deepEqual(await gwWatchTick(db), { skipped: 'off' });
  } finally { globalThis.fetch = real; }
});
