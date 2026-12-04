import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COLLECTION_NAMES, COLLECTIONS, holdsSecrets, collection } from '../api/_lib/data/collections.js';
import { parseApproval, parseAuditRow, parseNetPolicy, parseRow, parseSealedRow, CONTRACTED } from '../api/_lib/data/contracts.js';

const API_DIR = path.join(process.cwd(), 'api');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** Every literal collection name the code actually reaches for. */
function usedCollections(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of walk(API_DIR)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\.collection\(\s*['"`]([a-zA-Z_0-9]+)['"`]\s*\)/g)) {
      const name = m[1];
      const list = found.get(name) ?? [];
      list.push(path.relative(process.cwd(), file));
      found.set(name, list);
    }
  }
  return found;
}

test('every collection the code reaches for is declared in the registry', () => {
  const used = usedCollections();
  const missing = [...used.keys()].filter((n) => !COLLECTION_NAMES.includes(n));
  assert.deepEqual(missing, [], `undeclared collections: ${missing.map((n) => `${n} (${used.get(n)![0]})`).join(', ')}`);
});

test('the registry has no duplicates and every name is snake case', () => {
  assert.equal(new Set(COLLECTION_NAMES).size, COLLECTION_NAMES.length);
  for (const n of COLLECTION_NAMES) assert.match(n, /^[a-z][a-z0-9_]*$/, `${n} is not snake case`);
});

test('a secret collection is marked as one, and a plain one is not', () => {
  assert.equal(holdsSecrets('net_credentials'), true);
  assert.equal(holdsSecrets('gw_products'), true);
  assert.equal(holdsSecrets('tasks'), false);
  assert.equal(holdsSecrets('not_a_collection'), false);
});

test('collection() refuses a name that is not declared', () => {
  const db = { collection: (n: string) => ({ name: n }) };
  assert.equal(collection(db as any, 'tasks').kind, 'queue');
  assert.throws(() => collection(db as any, 'nope' as any), /unknown collection/);
  assert.deepEqual(Object.keys(COLLECTIONS).length, COLLECTION_NAMES.length);
});

test('the policy contract accepts a real policy and refuses a broken one', () => {
  const good = { _id: 'global', enabled: true, monthlySpendLimitUsd: 0, privacyPolicyAccepted: false, killSwitch: { active: false, at: null, reason: '' } };
  assert.equal(parseNetPolicy(good).ok, true);
  const bad = parseNetPolicy({ _id: 'global', monthlySpendLimitUsd: -1, killSwitch: { active: 'yes' } });
  assert.equal(bad.ok, false);
  assert.ok(!bad.ok && bad.errors.length >= 2);
});

test('an approval must be asked for by the gateway and only ever decided by the owner', () => {
  const base = { _id: 'a1', fingerprint: 'fp', provider: 'openai', estUsd: 0.2, status: 'pending', requestedBy: 'gateway', expiresAt: new Date().toISOString() };
  assert.equal(parseApproval(base).ok, true);
  assert.equal(parseApproval({ ...base, decidedBy: 'gateway' }).ok, false);
  assert.equal(parseApproval({ ...base, requestedBy: 'someone' }).ok, false);
  assert.equal(parseApproval({ ...base, status: 'maybe' }).ok, false);
  assert.equal(parseApproval({ ...base, expiresAt: 'soon' }).ok, false);
});

test('an audit row needs a time, a type and a text target', () => {
  assert.equal(parseAuditRow({ at: new Date().toISOString(), type: 'dispatch_ok', target: 'gemini', detail: 'ok' }).ok, true);
  assert.equal(parseAuditRow({ at: 'x', type: 'dispatch_ok', target: 'gemini', detail: 'ok' }).ok, false);
});

test('a sealed row needs its three parts and nothing is read out of it', () => {
  const sealed = { _id: 'openai', iv: 'a', tag: 'b', ct: 'c' };
  assert.equal(parseSealedRow(sealed).ok, true);
  const parsed = parseSealedRow(sealed);
  assert.ok(parsed.ok && !JSON.stringify(parsed.value).includes('secret'));
  assert.equal(parseSealedRow({ _id: 'openai', iv: 'a' }).ok, false);
});

test('parseRow falls back safely for a collection with no contract yet', () => {
  assert.equal(parseRow('wiki_pages', { _id: 'w1', title: 'x' }).ok, true);
  assert.equal(parseRow('wiki_pages', 'not a record' as any).ok, false);
  assert.ok(CONTRACTED.length >= 9, 'the core records carry a written contract');
});

test('a task must carry a goal and a known state', () => {
  const good = { _id: 't1', goal: 'check the inbox', status: 'queued', createdAt: new Date().toISOString() };
  assert.equal(parseRow('tasks', good).ok, true);
  assert.equal(parseRow('tasks', { _id: 't2', status: 'queued' }).ok, false, 'no goal');
  assert.equal(parseRow('tasks', { _id: 't3', goal: 'x', status: 'whatever' }).ok, false, 'unknown state');
});

test('the newer contracts accept a real record and refuse a broken one', () => {
  assert.equal(parseRow('routines', { _id: 'r1', kind: 'digest', everyMinutes: 60, enabled: true }).ok, true);
  assert.equal(parseRow('routines', { _id: 'r1', kind: 'digest', everyMinutes: 0 }).ok, false);
  assert.equal(parseRow('promises', { _id: 'p1', text: 'send the file', status: 'open' }).ok, true);
  assert.equal(parseRow('promises', { _id: 'p1', text: 'x', status: 'maybe' }).ok, false);
  assert.equal(parseRow('wiki_pages', { _id: 'w1', title: 'Runbook' }).ok, true);
  assert.equal(parseRow('wiki_pages', { _id: 'w1' }).ok, false, 'a wiki page needs a title');
  assert.equal(parseRow('paid_jobs', { _id: 'j1', state: 'running', estUsd: 0.1 }).ok, true);
  assert.equal(parseRow('paid_jobs', { _id: 'j1', state: 'running', estUsd: 'lots' }).ok, false);
});

test('the queue and reminder contracts hold their own required fields', () => {
  assert.equal(parseRow('reminders', { _id: 'r1', text: 'call back', at: new Date().toISOString(), status: 'pending' }).ok, true);
  assert.equal(parseRow('reminders', { _id: 'r1', text: 'x', at: 'soon', status: 'pending' }).ok, false);
  assert.equal(parseRow('artifacts', { _id: 'a1', name: 'f.png', kind: 'image', mime: 'image/png', size: 10, sha: 'abc' }).ok, true);
  assert.equal(parseRow('artifacts', { _id: 'a1', name: 'f.png', kind: 'image', mime: 'image/png', size: -1, sha: 'abc' }).ok, false);
  for (const q of ['drive_actions', 'gh_actions', 'gw_actions'] as const) {
    assert.equal(parseRow(q, { _id: 'x1', status: 'pending_approval' }).ok, true, q);
    assert.equal(parseRow(q, { _id: 'x1' }).ok, false, q);
  }
});
