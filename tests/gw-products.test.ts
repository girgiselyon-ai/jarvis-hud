import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
process.env.GOOGLE_CLIENT_ID = 'cid';
process.env.GOOGLE_CLIENT_SECRET = 'csecret';

import { GW_GMAILCAL, GW_PRODUCTS, GW_SCOPES, GW_SELECTION_IDS, gwCallback, gwDisconnectAll, gwLast, gwProductDisconnect, gwProductScope, gwProductStart, gwProductsStart, gwProductsStatus, gwProductToken, gwProbe, gwSelectionScopes, queueGwAction } from '../api/_lib/gworkspace';
import { fakeDb } from './fakedb';
import { driveOpen, driveSeal } from '../api/_lib/drive';

const calls: string[] = [];
const jsonRes = (x: any, status = 200) => ({ ok: status < 300, status, json: async () => x, text: async () => JSON.stringify(x), headers: { get: () => null } }) as any;

let grantedScope = '';
before(() => {
  globalThis.fetch = (async (url: any, init?: any) => {
    const u = String(url);
    calls.push(`${String(init?.method ?? 'GET')} ${u}`);
    if (u.startsWith('https://oauth2.googleapis.com/token') && String(init?.body ?? '').includes('authorization_code')) return jsonRes({ refresh_token: 'rt-p', access_token: 'at-p', scope: grantedScope });
    if (u.startsWith('https://oauth2.googleapis.com/token')) return jsonRes({ access_token: 'at-p2' });
    if (u.startsWith('https://oauth2.googleapis.com/revoke')) return jsonRes({});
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

test('registry: the five approved products, each with its own consent scope', () => {
  assert.deepEqual(Object.keys(GW_PRODUCTS).sort(), ['analytics', 'docs', 'sheets', 'tasks', 'youtube']);
  assert.equal(GW_PRODUCTS.sheets.levels.read, 'https://www.googleapis.com/auth/spreadsheets.readonly');
  assert.equal(GW_PRODUCTS.sheets.levels.write, 'https://www.googleapis.com/auth/spreadsheets');
  assert.equal(GW_PRODUCTS.docs.levels.read, 'https://www.googleapis.com/auth/documents.readonly');
  assert.equal(GW_PRODUCTS.docs.levels.write, 'https://www.googleapis.com/auth/documents');
  assert.equal(GW_PRODUCTS.tasks.levels.read, 'https://www.googleapis.com/auth/tasks.readonly');
  assert.equal(GW_PRODUCTS.tasks.levels.write, 'https://www.googleapis.com/auth/tasks');
  assert.equal(GW_PRODUCTS.analytics.levels.read, 'https://www.googleapis.com/auth/analytics.readonly');
  assert.equal(GW_PRODUCTS.youtube.levels.read, 'https://www.googleapis.com/auth/youtube.readonly');
});

test('analytics is read only by design; youtube has a write level (upload and edit)', () => {
  assert.equal('write' in GW_PRODUCTS.analytics.levels, false);
  assert.equal(GW_PRODUCTS.youtube.levels.write, 'https://www.googleapis.com/auth/youtube');
  assert.equal(gwProductScope('analytics', 'write'), null);
  assert.equal(gwProductScope('youtube', 'write'), 'https://www.googleapis.com/auth/youtube');
  assert.equal(gwProductScope('sheets', 'write'), GW_PRODUCTS.sheets.levels.write);
  assert.equal(gwProductScope('sheets', 'read'), GW_PRODUCTS.sheets.levels.read);
  assert.equal(gwProductScope('bogus', 'read'), null);
  assert.equal(gwProductScope('sheets', 'bogus'), null);
});

test('start asks consent for exactly one product scope and remembers product + level in state', async () => {
  const db = fakeDb();
  const r = await gwProductStart(db, 'x.vercel.app', 'sheets', 'write');
  assert.equal(r.ok, true);
  const url = new URL((r as any).url);
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/spreadsheets');
  assert.equal(url.searchParams.get('include_granted_scopes'), 'false');
  const state = String(url.searchParams.get('state'));
  const st = await db.collection('gw_state').findOne({ _id: state });
  assert.equal(st.product, 'sheets');
  assert.equal(st.level, 'write');
});

test('start rejects unknown products and disallowed levels without touching the store', async () => {
  const db = fakeDb();
  assert.equal((await gwProductStart(db, 'x.vercel.app', 'bogus', 'read')).ok, false);
  assert.equal((await gwProductStart(db, 'x.vercel.app', 'analytics', 'write')).ok, false);
  assert.deepEqual(await db.collection('gw_state').find({}).toArray(), []);
});

test('callback stores a product connection only when the granted scope matches the request exactly', async () => {
  const db = fakeDb();
  const start = await gwProductStart(db, 'x.vercel.app', 'tasks', 'read');
  const state = new URL((start as any).url).searchParams.get('state') as string;
  grantedScope = 'https://www.googleapis.com/auth/tasks.readonly';
  const ok = await gwCallback(db, 'x.vercel.app', 'code-1', state);
  assert.equal(ok.ok, true);
  const rec = await db.collection('gw_products').findOne({ _id: 'tasks' });
  assert.ok(rec?.ct, 'sealed refresh token stored');
  assert.equal(rec.level, 'read');
});

test('callback refuses a product grant that carries anything beyond the requested scope', async () => {
  const db = fakeDb();
  const start = await gwProductStart(db, 'x.vercel.app', 'docs', 'read');
  const state = new URL((start as any).url).searchParams.get('state') as string;
  grantedScope = 'https://www.googleapis.com/auth/documents.readonly https://www.googleapis.com/auth/drive.readonly';
  const r = await gwCallback(db, 'x.vercel.app', 'code-2', state);
  assert.equal(r.ok, false);
  assert.equal(await db.collection('gw_products').findOne({ _id: 'docs' }), null);
});

test('status reports each product with its live level, scope and available levels', async () => {
  const db = fakeDb();
  await db.collection('gw_products').insertOne({ _id: 'sheets', ...sealRec('rt-s'), level: 'write', since: 'now' });
  const rows = await gwProductsStatus(db);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].id, 'gmailcal');
  const sheets = rows.find((x) => x.id === 'sheets');
  assert.equal(sheets.connected, true);
  assert.equal(sheets.level, 'write');
  assert.equal(sheets.scope, 'https://www.googleapis.com/auth/spreadsheets');
  assert.deepEqual(sheets.levels, ['read', 'write']);
  const yt = rows.find((x) => x.id === 'youtube');
  assert.equal(yt.connected, false);
  assert.equal(yt.level, null);
  assert.deepEqual(yt.levels, ['read', 'write']);
});

test('disconnect revokes at Google and deletes the sealed copy; unknown product is a no-op failure', async () => {
  const db = fakeDb();
  await db.collection('gw_products').insertOne({ _id: 'youtube', ...sealRec('rt-y'), level: 'read', since: 'now' });
  const r = await gwProductDisconnect(db, 'youtube');
  assert.equal(r.ok, true);
  assert.equal(r.revoked, true);
  assert.ok(calls.some((c) => c.startsWith('POST https://oauth2.googleapis.com/revoke')));
  assert.equal(await db.collection('gw_products').findOne({ _id: 'youtube' }), null);
  assert.equal((await gwProductDisconnect(db, 'bogus')).ok, false);
});

test('a product access token refreshes from that product own sealed grant', async () => {
  const db = fakeDb();
  await db.collection('gw_products').insertOne({ _id: 'docs', ...sealRec('rt-d'), level: 'read', since: 'now' });
  const t = await gwProductToken(db, 'docs');
  assert.equal(t, 'at-p2');
  assert.equal(await gwProductToken(db, 'bogus'), null);
});

test('combined consent: one URL carries every selected scope, callback needs the exact set, products share one token group', async () => {
  const db = fakeDb();
  const r: any = await gwProductsStart(db, 'h.example', [{ product: 'sheets', level: 'write' }, { product: 'docs', level: 'read' }, { product: 'youtube', level: 'read' }]);
  assert.equal(r.ok, true);
  const sc = new URL(r.url).searchParams.get('scope')!.split(' ').sort();
  assert.deepEqual(sc, [GW_PRODUCTS.docs.levels.read, GW_PRODUCTS.sheets.levels.write, GW_PRODUCTS.youtube.levels.read].sort());
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = sc.join(' ');
  const ok = await gwCallback(db, 'h.example', 'code', st._id);
  assert.equal(ok.ok, true);
  const a: any = await db.collection('gw_products').findOne({ _id: 'sheets' });
  const b: any = await db.collection('gw_products').findOne({ _id: 'docs' });
  assert.equal(a.level, 'write'); assert.equal(b.level, 'read'); assert.equal(a.grp, b.grp);
  // a grant missing one scope is refused and stores nothing new
  const db2 = fakeDb();
  await gwProductsStart(db2, 'h.example', [{ product: 'sheets', level: 'write' }, { product: 'docs', level: 'read' }]);
  const st2: any = (await db2.collection('gw_state').find({}).toArray())[0];
  grantedScope = GW_PRODUCTS.sheets.levels.write;
  assert.equal((await gwCallback(db2, 'h.example', 'code', st2._id)).ok, false);
  assert.equal(await db2.collection('gw_products').findOne({ _id: 'sheets' }), null);
  // extra scope refused too
  await gwProductsStart(db2, 'h.example', [{ product: 'sheets', level: 'write' }]);
  const st3: any = (await db2.collection('gw_state').find({}).toArray())[0];
  grantedScope = `${GW_PRODUCTS.sheets.levels.write} ${GW_PRODUCTS.docs.levels.write}`;
  assert.equal((await gwCallback(db2, 'h.example', 'code', st3._id)).ok, false);
});

test('combined consent rejects bad selections', async () => {
  const db = fakeDb();
  assert.equal((await gwProductsStart(db, 'h', [])).ok, false);
  assert.equal((await gwProductsStart(db, 'h', [{ product: 'analytics', level: 'write' }])).ok, false);
  assert.equal((await gwProductsStart(db, 'h', [{ product: 'sheets', level: 'read' }, { product: 'sheets', level: 'write' }])).ok, false);
});

test('disconnecting one of a combined group keeps the shared Google token until the last one', async () => {
  const db = fakeDb();
  await gwProductsStart(db, 'h', [{ product: 'sheets', level: 'read' }, { product: 'docs', level: 'read' }]);
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = `${GW_PRODUCTS.sheets.levels.read} ${GW_PRODUCTS.docs.levels.read}`;
  await gwCallback(db, 'h', 'code', st._id);
  calls.length = 0;
  await gwProductDisconnect(db, 'sheets');
  assert.ok(!calls.some((c) => c.includes('revoke')));
  await gwProductDisconnect(db, 'docs');
  assert.ok(calls.some((c) => c.includes('revoke')));
});

test('one checklist: Gmail + Calendar is a row with its own levels, first in the list', () => {
  assert.equal(GW_SELECTION_IDS[0], 'gmailcal');
  // Drive joined the same checklist on 2026-12-04: one connect icon, one SAVE, ONE Google screen.
  assert.equal(GW_SELECTION_IDS[1], 'drive');
  assert.deepEqual(GW_SELECTION_IDS.slice(2), Object.keys(GW_PRODUCTS));
  assert.deepEqual(gwSelectionScopes('drive', 'write'), ['https://www.googleapis.com/auth/drive.file']);
  assert.deepEqual(gwSelectionScopes('drive', 'full'), ['https://www.googleapis.com/auth/drive']);
  assert.equal(gwSelectionScopes('drive', 'bogus'), null);
  assert.deepEqual(gwSelectionScopes('gmailcal', 'read'), ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.events.owned']);
  assert.deepEqual(gwSelectionScopes('gmailcal', 'write'), [...GW_SCOPES]);
  assert.equal(gwSelectionScopes('gmailcal', 'bogus'), null);
  assert.deepEqual(gwSelectionScopes('sheets', 'read'), [GW_PRODUCTS.sheets.levels.read]);
  assert.equal(GW_GMAILCAL.label, 'Gmail + Calendar');
});

test('one SAVE: a single consent that includes Gmail + Calendar stores every row and puts mail+calendar in gw_conn', async () => {
  const db = fakeDb();
  const r: any = await gwProductsStart(db, 'h.example', [{ product: 'gmailcal', level: 'write' }, { product: 'sheets', level: 'write' }]);
  assert.equal(r.ok, true);
  const scopes = new URL(r.url).searchParams.get('scope')!.split(' ').sort();
  assert.equal(scopes.length, 5);
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = scopes.join(' ');
  assert.equal((await gwCallback(db, 'h.example', 'code', st._id)).ok, true);
  const conn: any = await db.collection('gw_conn').findOne({ _id: 'main' });
  assert.ok(conn?.ct, 'Gmail + Calendar saved from the same consent');
  assert.match(String(conn.scopes), /gmail\.send/);
  const sh: any = await db.collection('gw_products').findOne({ _id: 'sheets' });
  assert.equal(sh.grp, conn.grp, 'one consent, one token group');
  const rows = await gwProductsStatus(db);
  const gc = rows.find((x) => x.id === 'gmailcal');
  assert.equal(gc.connected, true);
  assert.equal(gc.level, 'write');
  assert.equal(await gwLast(db), null);
});

test('one consent that includes Drive stores drive_conn from the same request, never a second screen', async () => {
  const db = fakeDb();
  const r: any = await gwProductsStart(db, 'h.example', [{ product: 'gmailcal', level: 'write' }, { product: 'drive', level: 'write' }]);
  assert.equal(r.ok, true);
  const scopes = new URL(r.url).searchParams.get('scope')!.split(' ').sort();
  assert.ok(scopes.includes('https://www.googleapis.com/auth/drive.file'), 'the drive scope rides in the same authorization request');
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = scopes.join(' ');
  assert.equal((await gwCallback(db, 'h.example', 'code', st._id)).ok, true);
  const dc: any = await db.collection('drive_conn').findOne({ _id: 'main' });
  assert.ok(dc?.ct, 'Drive saved from the same consent');
  // The Drive module must be able to open what the combined consent sealed, or every Drive action dies on 502.
  assert.equal(driveOpen(dc, key), 'rt-p');
  assert.equal(dc.full, false);
  assert.equal(dc.folderId, null);
  assert.equal(await db.collection('gw_products').findOne({ _id: 'drive' }), null, 'Drive is not a gw product row');
});

test('a Drive record sealed with the old gworkspace AAD still opens, and a fresh seal round-trips', () => {
  const legacyIv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, legacyIv);
  c.setAAD(Buffer.from('gworkspace'));
  const ct = Buffer.concat([c.update('rt-legacy', 'utf8'), c.final()]);
  const legacy = { iv: legacyIv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
  assert.equal(driveOpen(legacy, key), 'rt-legacy', 'a connection made before the fix is not lost');
  assert.equal(driveOpen(driveSeal('rt-new', key), key), 'rt-new');
});

test('disconnect all switches every Google row off together with one revoke at Google', async () => {
  const db = fakeDb();
  await db.collection('gw_products').insertOne({ _id: 'docs', ...sealRec('rt-d'), level: 'read', since: 'now' });
  await db.collection('drive_conn').insertOne({ _id: 'main', ...sealRec('rt-drive'), email: 'x@y', since: 'now', folderId: null, full: false });
  const before = calls.filter((c) => c.includes('oauth2.googleapis.com/revoke')).length;
  const r = await gwDisconnectAll(db);
  assert.equal(r.ok, true);
  assert.equal(await db.collection('gw_products').findOne({ _id: 'docs' }), null);
  assert.equal(await db.collection('drive_conn').findOne({ _id: 'main' }), null);
  assert.ok(r.removed.includes('docs') && r.removed.includes('drive'));
  assert.equal(calls.filter((c) => c.includes('oauth2.googleapis.com/revoke')).length, before + 1, 'exactly one revoke for all of them');
});

test('a consent that grants less than asked comes back as partial with the rows still missing', async () => {
  const db = fakeDb();
  await gwProductsStart(db, 'h', [{ product: 'gmailcal', level: 'write' }, { product: 'sheets', level: 'read' }]);
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = 'https://www.googleapis.com/auth/spreadsheets.readonly';
  const r = await gwCallback(db, 'h', 'code', st._id);
  assert.equal(r.ok, false);
  assert.equal((r as any).error, 'partial');
  const last: any = await gwLast(db);
  assert.deepEqual(last.partial.map((x: any) => x.product), ['gmailcal']);
  assert.ok(last.missing.includes('gmail.send'));
});

test('the probe reports Google own error per row and switches a dead row off', async () => {
  const db = fakeDb();
  await db.collection('gw_products').insertOne({ _id: 'docs', ...sealRec('rt-d'), level: 'read', since: 'now' });
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/token')) return jsonRes({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400);
    throw new Error('unexpected fetch ' + url);
  }) as any;
  try {
    const p = await gwProbe(db);
    const docs = p.products.find((x: any) => x.id === 'docs');
    assert.equal(docs.live, false);
    assert.match(String(docs.error), /invalid_grant/);
    assert.equal(await db.collection('gw_products').findOne({ _id: 'docs' }), null);
    assert.equal(p.products.find((x: any) => x.id === 'sheets').live, false);
  } finally { globalThis.fetch = realFetch; }
});

test('switching off Gmail + Calendar never revokes the consent the other rows share', async () => {
  const db = fakeDb();
  await gwProductsStart(db, 'h', [{ product: 'gmailcal', level: 'write' }, { product: 'docs', level: 'read' }]);
  const st: any = (await db.collection('gw_state').find({}).toArray())[0];
  grantedScope = [...GW_SCOPES, GW_PRODUCTS.docs.levels.read].join(' ');
  assert.equal((await gwCallback(db, 'h', 'code', st._id)).ok, true);
  calls.length = 0;
  await gwProductDisconnect(db, 'gmailcal');
  assert.ok(!calls.some((c) => c.includes('revoke')), 'the shared Google grant is left alone');
  assert.equal(await db.collection('gw_conn').findOne({ _id: 'main' }), null);
});

test('a READ ONLY Gmail + Calendar connection refuses to send or trash instead of failing at Google', async () => {
  const db = fakeDb();
  await db.collection('gw_conn').insertOne({ _id: 'main', ...sealRec('rt-g'), email: 'x@y.z', scopes: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.events.owned', since: 'now' });
  const send = await queueGwAction(db, 'gmail_send', { to: 'a@b.co', subject: 'hi', body: 'there' });
  assert.equal(send.ok, false);
  assert.match(String((send as any).error), /READ ONLY/);
  const trash = await queueGwAction(db, 'gmail_trash', { messageId: 'abcdef123456' });
  assert.equal(trash.ok, false);
  assert.match(String((trash as any).error), /READ ONLY/);
});

test('nothing is revoked at Google while the Drive connection still lives on the same project', async () => {
  const db = fakeDb();
  await db.collection('drive_conn').insertOne({ _id: 'main', ...sealRec('rt-drive'), folderId: 'f1' });
  await db.collection('gw_products').insertOne({ _id: 'youtube', ...sealRec('rt-y'), level: 'read', since: 'now' });
  await db.collection('gw_conn').insertOne({ _id: 'main', ...sealRec('rt-g'), scopes: 'https://www.googleapis.com/auth/gmail.readonly', since: 'now' });
  calls.length = 0;
  await gwProductDisconnect(db, 'youtube');
  await gwProductDisconnect(db, 'gmailcal');
  assert.ok(!calls.some((c) => c.includes('revoke')), 'revoking here would cancel the Drive grant too');
});
