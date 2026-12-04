process.env.JARVIS_TEST_DB = '1';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { createSession, getSession, requireSession, sameOrigin, sha, signSid } from '../api/_lib/session.js';

const db = fakeDb();
(globalThis as any).__jarvisTestDb = db;

const mkRes = () => {
  const h: Record<string, string> = {};
  return { headers: h, setHeader: (k: string, v: string) => { h[k] = v; }, status(c: number) { (this as any).code = c; return this; }, json() { return this; } } as any;
};

async function login() {
  const res = mkRes();
  const csrf = await createSession({ headers: { 'user-agent': 'test' } } as any, res);
  const cookie = String(res.headers['Set-Cookie'] ?? '');
  const value = cookie.split(';')[0].replace(/^jv_sid=/, '');
  return { csrf, value };
}

test('the session cookie is signed and a made-up value is refused', async () => {
  const { csrf, value } = await login();
  assert.match(value, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, 'token.signature');
  const good = await getSession({ headers: { cookie: `jv_sid=${value}` } } as any, false);
  assert.ok(good, 'the signed cookie opens the session');
  assert.equal(good!.csrf, csrf);
  const forged = value.split('.')[0] + '.' + 'A'.repeat(43);
  assert.equal(await getSession({ headers: { cookie: `jv_sid=${forged}` } } as any, false), null);
  assert.equal(await getSession({ headers: { cookie: `jv_sid=${value.split('.')[0]}` } } as any, false), null, 'an unsigned legacy cookie no longer opens anything');
});

test('the signature is stable across instances because the key lives in the store', async () => {
  const { value } = await login();
  const token = value.split('.')[0];
  assert.equal(value.split('.')[1], await signSid(token));
  const doc: any = await db.collection('settings').findOne({ _id: 'sessionKey' });
  assert.ok(doc?.secret, 'a signing key was created once');
});

test('writes from another origin are refused, same-origin and originless clients are not', async () => {
  const { csrf, value } = await login();
  const base = { method: 'POST', headers: { cookie: `jv_sid=${value}`, 'x-csrf-token': csrf, host: 'jarvis.example', origin: 'https://jarvis.example' } };
  const okRes = mkRes();
  assert.ok(await requireSession(base as any, okRes));
  const bad = { ...base, headers: { ...base.headers, origin: 'https://evil.example' } };
  const badRes = mkRes();
  assert.equal(await requireSession(bad as any, badRes), null);
  assert.equal(badRes.code, 403);
  const noOrigin = { ...base, headers: { cookie: base.headers.cookie, 'x-csrf-token': csrf, host: 'jarvis.example' } };
  assert.ok(await requireSession(noOrigin as any, mkRes()));
});

test('the CSRF token is still required on a write even from the right origin', async () => {
  const { value } = await login();
  const res = mkRes();
  const s = await requireSession({ method: 'POST', headers: { cookie: `jv_sid=${value}`, host: 'jarvis.example', origin: 'https://jarvis.example' } } as any, res);
  assert.equal(s, null);
  assert.equal(res.code, 401);
});

test('a proxy host header is read from the first entry only', async () => {
  assert.equal(sameOrigin({ headers: { origin: 'https://a.example', 'x-forwarded-host': 'a.example, b.example' } }), true);
  assert.equal(sameOrigin({ headers: { origin: 'https://a.example', host: 'b.example' } }), false);
  assert.equal(sameOrigin({ headers: { origin: 'not a url', host: 'b.example' } }), false);
  assert.equal(sameOrigin({ headers: { host: 'b.example' } }), true);
});

test('the store keeps only the hash of the token, never the token', async () => {
  const { value } = await login();
  const token = value.split('.')[0];
  const row: any = await db.collection('sessions').findOne({ _id: sha(token) });
  assert.ok(row, 'session row is keyed by the hash');
  assert.equal(row._id.includes(token), false);
});
