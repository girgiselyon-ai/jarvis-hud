import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import handler from '../api/setup.ts';

process.env.JARVIS_TEST_DB = '1';
let db: any;
beforeEach(() => { db = fakeDb(); (globalThis as any).__jarvisTestDb = db; delete process.env.MEMORY_TOKEN; });

function call(method: string, body?: any, headers: Record<string, string> = {}) {
  const out: any = { status: 0, json: null, headers: {} as Record<string, string> };
  const res: any = { setHeader: (k: string, v: string) => { out.headers[k] = v; }, status(c: number) { out.status = c; return res; }, json(j: any) { out.json = j; return res; } };
  return handler({ method, body, headers }, res).then(() => out);
}
const create = (pass = 'correct horse 42') => call('POST', { action: 'create', ownerName: 'Test Owner', passcode: pass });

test('a fresh instance asks for setup; an instance with a server passcode never does', async () => {
  assert.equal((await call('GET')).json.needsSetup, true);
  process.env.MEMORY_TOKEN = 'server-pass';
  assert.equal((await call('GET')).json.needsSetup, false);
});

test('create rejects weak input, stores only hashes, and can only happen once', async () => {
  assert.equal((await create('short')).status, 400);
  const r = await create();
  assert.equal(r.status, 200);
  assert.match(r.json.recoveryCode, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  assert.ok(r.headers['Set-Cookie']);
  const stored = JSON.stringify(db.collection('owner_setup').rows);
  assert.ok(!stored.includes('correct horse 42'));
  assert.ok(!stored.includes(r.json.recoveryCode));
  assert.equal((await create('another pass 99')).status, 409);
});

test('recovery spends the code and issues a fresh one; the old one stops working', async () => {
  const first = (await create()).json.recoveryCode;
  const r = await call('POST', { action: 'recover', recoveryCode: first, newPasscode: 'brand new pass 7' });
  assert.equal(r.status, 200);
  const fresh = r.json.recoveryCode;
  assert.ok(fresh && fresh !== first);
  assert.equal((await call('POST', { action: 'recover', recoveryCode: first, newPasscode: 'brand new pass 8' })).status, 401);
  assert.equal((await call('POST', { action: 'recover', recoveryCode: fresh, newPasscode: 'brand new pass 9' })).status, 200);
});

test('recovery locks after 5 wrong codes, even for the right code', async () => {
  const code = (await create()).json.recoveryCode;
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', { action: 'recover', recoveryCode: 'AAAA-AAAA-AAAA-AAAA', newPasscode: 'brand new pass 7' })).status, 401);
  assert.equal((await call('POST', { action: 'recover', recoveryCode: code, newPasscode: 'brand new pass 7' })).status, 429);
});

test('recovery before any owner exists is refused', async () => {
  assert.equal((await call('POST', { action: 'recover', recoveryCode: 'AAAA-AAAA-AAAA-AAAA', newPasscode: 'brand new pass 7' })).status, 409);
});

test('change needs a session, the right current passcode, and locks after 5 wrong tries', async () => {
  assert.equal((await call('POST', { action: 'change', currentPasscode: 'x', newPasscode: 'new pass 12345' })).status, 401);
  const made = await create();
  const sid = /jv_sid=([^;]+)/.exec(made.headers['Set-Cookie'])![1];
  const h = { cookie: `jv_sid=${sid}`, 'x-csrf-token': made.json.csrf };
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', { action: 'change', currentPasscode: 'wrong pass 000', newPasscode: 'new pass 12345' }, h)).status, 401);
  assert.equal((await call('POST', { action: 'change', currentPasscode: 'correct horse 42', newPasscode: 'new pass 12345' }, h)).status, 429);
});

test('change with the right passcode succeeds and the old passcode stops verifying', async () => {
  const made = await create();
  const sid = /jv_sid=([^;]+)/.exec(made.headers['Set-Cookie'])![1];
  const h = { cookie: `jv_sid=${sid}`, 'x-csrf-token': made.json.csrf };
  assert.equal((await call('POST', { action: 'change', currentPasscode: 'correct horse 42', newPasscode: 'new pass 12345' }, h)).status, 200);
  assert.equal((await call('POST', { action: 'change', currentPasscode: 'correct horse 42', newPasscode: 'new pass 67890' }, h)).status, 401);
  assert.equal((await call('POST', { action: 'change', currentPasscode: 'new pass 12345', newPasscode: 'new pass 67890' }, h)).status, 200);
});

test('GET /api/setup tells an outsider only whether setup is needed, never the owner name', async () => {
  assert.deepEqual(Object.keys((await call('GET')).json), ['needsSetup']);
  await create();
  const after = (await call('GET')).json;
  assert.deepEqual(Object.keys(after), ['needsSetup']);
  assert.ok(!JSON.stringify(after).includes('Test Owner'));
});
