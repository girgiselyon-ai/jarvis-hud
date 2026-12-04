import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fakeDb } from './fakedb.ts';
import { verifyGithubSignature, recordHook, deadLetter, openIncident, closeIncident, listHooks, listIncidents, dispatchHook } from '../api/_lib/hooks.ts';

const sign = (body: string, secret: string) => 'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');

test('a delivery is trusted only when its signature matches', () => {
  const body = JSON.stringify({ zen: 'Keep it logically awesome.' });
  const secret = 'test-secret';
  const good = sign(body, secret);
  assert.equal(verifyGithubSignature(body, good, secret), true);
  assert.equal(verifyGithubSignature(body + ' ', good, secret), false, 'a changed body breaks the signature');
  assert.equal(verifyGithubSignature(body, good, 'another-secret'), false, 'the wrong secret is refused');
  assert.equal(verifyGithubSignature(body, undefined, secret), false, 'no header is refused');
  assert.equal(verifyGithubSignature(body, good, ''), false, 'no configured secret means nothing is trusted');
});

test('accepted, rejected and dead deliveries are all recorded with their reason', async () => {
  const db = fakeDb();
  await recordHook(db, { source: 'github', event: 'ping', delivery: 'd1', state: 'accepted', action: 'pong', payload: { zen: 'hi' } });
  await recordHook(db, { source: 'github', event: 'push', delivery: 'd2', state: 'rejected', reason: 'signature did not match' });
  await deadLetter(db, { source: 'github', event: 'push', delivery: 'd3', reason: 'the body was signed but is not valid JSON' });
  const rows = await listHooks(db);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.state).sort(), ['accepted', 'dead', 'rejected']);
  assert.match(String(rows.find((r) => r.delivery === 'd3')?.reason), /not valid JSON/);
  assert.equal(rows.find((r) => r.delivery === 'd1')?.action, 'pong');
});

test('an incident opens once per kind, counts repeats, and only the owner closes it', async () => {
  const db = fakeDb();
  const a = await openIncident(db, { kind: 'webhook_bad_signature', severity: 'high', summary: 'a delivery with a bad signature was rejected', diagnosis: 'secret mismatch' });
  assert.equal(a.created, true);
  const b = await openIncident(db, { kind: 'webhook_bad_signature', severity: 'high', summary: 'again', diagnosis: 'still mismatched' });
  assert.equal(b.created, false, 'a repeat does not pile up a second row');
  assert.equal(b.id, a.id);
  assert.equal(b.count, 2);
  assert.equal((await listIncidents(db, true)).length, 1);
  assert.equal((await closeIncident(db, a.id, 'fixed the secret', 'owner')).ok, true);
  assert.equal((await closeIncident(db, a.id, 'again', 'owner')).ok, false, 'closing twice is refused');
  const open = await listIncidents(db, true);
  assert.equal(open.length, 0, 'a closed incident is not open any more');
  const all = await listIncidents(db);
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'closed');
  assert.match(String(all[0].note), /fixed the secret/);
});

test('an accepted push becomes a notice and an unknown event is ignored honestly', async () => {
  const db = fakeDb();
  assert.equal(await dispatchHook(db, { event: 'ping', payload: {} }), 'pong');
  assert.match(await dispatchHook(db, { event: 'push', payload: { repository: { full_name: 'girgiselyon-ai/jarvis-hud' }, ref: 'refs/heads/main', commits: [1, 2] } }), /push/);
  assert.match(await dispatchHook(db, { event: 'pull_request', payload: { action: 'opened', pull_request: { number: 7 }, repository: { full_name: 'girgiselyon-ai/jarvis-hud' } } }), /pull_request opened/);
  assert.match(await dispatchHook(db, { event: 'star', payload: {} }), /ignored/);
  const audit = await db.collection('net_audit').find({}).toArray();
  assert.ok(audit.some((r: any) => r.type === 'hook_received'), 'a push is written to the audit trail');
  assert.ok(audit.some((r: any) => r.type === 'hook_ignored'), 'an unknown event is recorded as ignored, not faked');
});

test('the route verifies before it dispatches, and trusts nothing without a secret', () => {
  const route = fs.readFileSync('api/webhook.ts', 'utf8');
  assert.match(route, /bodyParser: false/, 'the raw body is needed for the HMAC');
  assert.match(route, /if \(!secret\)/, 'no secret means nothing is trusted');
  assert.match(route, /verifyGithubSignature\(/, 'the signature is checked');
  assert.ok(route.indexOf('verifyGithubSignature(') < route.indexOf('dispatchHook('), 'verification happens before any action');
  assert.match(route, /openIncident\(db, \{ kind: 'webhook_bad_signature'/, 'a bad signature opens an incident');
  assert.match(route, /deadLetter\(/, 'an unreadable body goes to the dead-letter list');
});

test('the companion exposes hook_ and incident_ as their own action families', () => {
  const c = fs.readFileSync('api/companion.ts', 'utf8');
  assert.match(c, /a\.startsWith\('hook_'\)/, 'hooks have their own prefix');
  assert.match(c, /a\.startsWith\('incident_'\)/, 'incidents have their own prefix');
  assert.match(c, /incident_close/, 'closing is an action');
  assert.match(c, /needs confirm/, 'closing needs an explicit confirm');
});

test('deliveries and incidents are visible in the interface, not only in the database', () => {
  const panel = fs.readFileSync('src/components/HooksPanel.tsx', 'utf8');
  assert.match(panel, /hook_list/, 'the panel reads the deliveries');
  assert.match(panel, /incident_list/, 'the panel reads the incidents');
  assert.match(panel, /incident_close/, 'closing is an action from the panel');
  assert.match(panel, /confirm: true/, 'closing needs the confirm');
  assert.match(panel, /every delivery is recorded as dead/, 'the empty state says why nothing arrived');
  const sec = fs.readFileSync('src/components/SecurityPanel.tsx', 'utf8');
  assert.match(sec, /HOOKS & INCIDENTS/, 'the panel has a visible section');
  assert.match(sec, /<HooksPanel \/>/, 'and it is rendered');
  const help = fs.readFileSync('src/lib/help.ts', 'utf8');
  assert.match(help, /SECURITY & AUDIT ← HOOKS & INCIDENTS/, 'the help names where to look');
});
