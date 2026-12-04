import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { sha, signSid } from '../api/_lib/session.ts';
import handler from '../api/companion.ts';

process.env.JARVIS_TEST_DB = '1';
let db: any;
beforeEach(() => { db = fakeDb(); (globalThis as any).__jarvisTestDb = db; });

function call(method: string, body: any, headers: Record<string, string> = {}, query: any = {}) {
  const out: any = { status: 0, json: null, headers: {} as Record<string, string> };
  const res: any = { setHeader: (k: string, v: string) => { out.headers[k] = v; }, status(c: number) { out.status = c; return res; }, json(j: any) { out.json = j; return res; }, end() { return res; } };
  return handler({ method, body, headers, query }, res).then(() => out);
}
async function session() {
  const token = 'tok-' + Math.random().toString(36).slice(2);
  const now = new Date();
  await db.collection('sessions').insertOne({ _id: sha(token), csrf: 'csrf1', createdAt: now, lastSeen: now, revoked: false, ua: 't' });
  return { cookie: `jv_sid=${token}.${await signSid(token)}`, 'x-csrf-token': 'csrf1' };
}

test('every HUD action refuses a caller with no session', async () => {
  for (const action of ['pair_code', 'studio_build', 'save_plan', 'save_run', 'media_run', 'wiki_delete', 'know_delete', 'core_delete', 'smoke_run']) {
    const r = await call('POST', { action });
    assert.equal(r.status, 401, action);
  }
  assert.equal((await call('GET', {}, {}, {})).status, 401);
});

test('a session without the CSRF token cannot write', async () => {
  const s = await session();
  const r = await call('POST', { action: 'pair_code' }, { cookie: s.cookie });
  assert.equal(r.status, 401);
});

test('device poll and report need a device token; an unknown token is refused', async () => {
  assert.equal((await call('POST', { action: 'poll' })).status, 401);
  assert.equal((await call('POST', { action: 'report', id: 'x', ok: true }, { authorization: 'Bearer dev_nope' })).status, 401);
});

test('pairing with a wrong one-time code is refused and returns no token', async () => {
  const r = await call('POST', { action: 'pair', code: 'WRONGCODE', name: 'x' });
  assert.equal(r.status, 403);
  assert.ok(!r.json.token);
});

test('pairing works once with a code from a signed-in session, and a second use fails', async () => {
  const s = await session();
  const pc = await call('POST', { action: 'pair_code' }, s);
  assert.equal(pc.status, 200);
  const code = pc.json.code ?? pc.json.pairCode;
  assert.ok(code, 'pair code returned');
  const ok = await call('POST', { action: 'pair', code, name: 'laptop' });
  assert.equal(ok.status, 200);
  assert.match(ok.json.token, /^dev_/);
  assert.equal((await call('POST', { action: 'pair', code, name: 'laptop2' })).status, 403);
  // the new device can poll and gets nothing to run
  const poll = await call('POST', { action: 'poll' }, { authorization: 'Bearer ' + ok.json.token });
  assert.equal(poll.status, 200);
  assert.deepEqual(poll.json.commands, []);
  // kill switch stops it
  await db.collection('net_policy').insertOne({ _id: 'global', killSwitch: { active: true } });
  const killed = await call('POST', { action: 'poll' }, { authorization: 'Bearer ' + ok.json.token });
  assert.equal(killed.status, 423);
});

test('deletes need an explicit confirm even with a valid session', async () => {
  const s = await session();
  for (const action of ['wiki_delete', 'know_delete', 'core_delete']) {
    const r = await call('POST', { action, slug: 'a', id: 'a' }, s);
    assert.equal(r.status, 400, action);
    assert.match(r.json.error, /confirm/);
  }
});

test('studio builds a real file for a signed-in session and reports it as not saved', async () => {
  const s = await session();
  const r = await call('POST', { action: 'studio_build', kind: 'csv', name: 't', content: 'a,b\n=1+1,2' }, s);
  assert.equal(r.status, 200);
  assert.equal(r.json.state, 'GENERATED_NOT_SAVED');
  assert.ok(Buffer.from(r.json.base64, 'base64').toString().includes("'=1+1"));
  assert.equal((await call('POST', { action: 'studio_build', kind: 'exe', name: 't', content: 'x' }, s)).status, 400);
});

test('the Drive callback never shows data and redirects to a fixed path', async () => {
  const r = await call('GET', {}, { host: 'h' }, { drive: 'callback', code: 'c', state: 'bad' });
  assert.equal(r.status, 302);
  assert.equal(r.headers['Location'], '/?drive=failed#settings');
});

test('run_announce peeks without marking; run_announced confirms; run_unannounce resets', async () => {
  const s = await session();
  const base = { goal: 'g', project: 'p', saved: '1 file(s)', files: ['a.md'], report: '', error: '', status: 'done', steps: [], msgs: [] };
  await db.collection('runs').insertOne({ ...base, _id: 'run-new', title: 'T', updatedAt: new Date().toISOString() });
  await db.collection('runs').insertOne({ ...base, _id: 'run-old', title: 'Old', updatedAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString() });
  const r1 = await call('POST', { action: 'run_announce' }, s);
  assert.equal(r1.status, 200);
  assert.equal(r1.json.runResults.length, 1);
  assert.equal(r1.json.runResults[0].id, 'run-new');
  // A peek marks nothing: an unconfirmed peek returns the same run again (render may have been lost).
  const r2 = await call('POST', { action: 'run_announce' }, s);
  assert.equal(r2.json.runResults.length, 1);
  // Confirm: only then is it announced, and the next peek is empty.
  await call('POST', { action: 'run_announced', ids: ['run-new'] }, s);
  const r3 = await call('POST', { action: 'run_announce' }, s);
  assert.equal(r3.json.runResults.length, 0);
  // Recovery: unannounce brings it back exactly once more.
  const u = await call('POST', { action: 'run_unannounce', id: 'run-new' }, s);
  assert.equal(u.json.ok, true);
  const r4 = await call('POST', { action: 'run_announce' }, s);
  assert.equal(r4.json.runResults.length, 1);
});

test('the agent catalog actions reach the server: the ceilings block can load, and a save sticks', async () => {
  const s = await session();
  // Before the fix these three actions fell through to 'unknown action' and the block could never load.
  const cat = await call('POST', { action: 'agent_catalog' }, s);
  assert.equal(cat.status, 200, JSON.stringify(cat.json));
  assert.ok(Array.isArray(cat.json.agents) && cat.json.agents.length >= 16, 'the catalog comes back');
  const met = await call('POST', { action: 'agent_metrics' }, s);
  assert.equal(met.status, 200);
  assert.ok(Array.isArray(met.json.agents));
  const id = String(cat.json.agents[0].id);
  const set = await call('POST', { action: 'agent_ceiling_set', agent: id, riskCeiling: 'R2', runBudgetUsd: 0.25, monthlyBudgetUsd: 2 }, s);
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(set.json.agent.riskCeiling, 'R2');
  const again = await call('POST', { action: 'agent_catalog' }, s);
  const saved = again.json.agents.find((x: any) => x.id === id);
  assert.equal(saved.riskCeiling, 'R2');
  assert.equal(saved.monthlyBudgetUsd, 2);
});
