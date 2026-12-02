// Stage 11: the PROFILE layer. Decision events are recorded with a rolling cap, DISTILL only ever
// proposes (never writes), approval/edit/rejection work, and only approved facts reach the chat context.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { observeDecision, profileList, profileDecide, profileDelete, profileDistill, parseProfileCandidates, profileContext, MAX_EVENTS } from '../api/_lib/profile.ts';
import { corePropose, coreDecide } from '../api/_lib/core.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.API_KEY;
delete process.env.TAVILY_API_KEY;

const stubFetch = (routes: Record<string, { status?: number; body?: any }>) => {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: any) => {
    const u = String(url);
    const hit = Object.entries(routes).find(([k]) => u.startsWith(k));
    if (!hit) throw new Error(`unexpected network call: ${u}`);
    const r = hit[1];
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return { restore: () => { globalThis.fetch = orig; } };
};

test('observeDecision records events with a rolling cap, and a core decision is observed', async () => {
  const db = fakeDb();
  for (let i = 0; i < MAX_EVENTS + 5; i++) await observeDecision(db, 'test', `event ${i}`);
  const n = await db.collection('profile_events').countDocuments({});
  assert.equal(n, MAX_EVENTS);
  const p = await corePropose(db, { kind: 'add', text: 'he likes short answers', category: 'preference' });
  assert.equal(p.ok, true);
  await coreDecide(db, p.id, true, 'he likes very short answers');
  const all = await db.collection('profile_events').find({}).toArray();
  assert.ok(all.some((e: any) => String(e.what).includes('approved after an edit') && String(e.detail).includes('very short')));
});

test('parseProfileCandidates validates kinds and drops junk', () => {
  assert.deepEqual(parseProfileCandidates('[{"text":"prefers concise Arabic replies","kind":"taste"}]'), [{ text: 'prefers concise Arabic replies', kind: 'taste' }]);
  assert.deepEqual(parseProfileCandidates('[]'), []);
  assert.deepEqual(parseProfileCandidates('not json'), []);
  assert.deepEqual(parseProfileCandidates('[{"text":"x","kind":"weird"}]'), []); // too short + bad kind
  const many = parseProfileCandidates('[{"text":"aaaaaaa1","kind":"habit"},{"text":"aaaaaaa2","kind":"decision"},{"text":"aaaaaaa3","kind":"taste"},{"text":"aaaaaaa4","kind":"taste"}]');
  assert.equal(many.length, 3);
});

test('profileDistill proposes only, never writes; approval lands the fact, context shows approved only', async () => {
  const db = fakeDb();
  for (let i = 0; i < 5; i++) await observeDecision(db, 'core add approved after an edit', 'shorter wording please');
  // no saved keys -> the env chain answers; GEMINI is deleted above, so the Groq env path is stubbed
  process.env.GROQ_API_KEY = 'test-groq';
  const f2 = stubFetch({ 'https://api.groq.com/openai/v1/chat/completions': { body: { choices: [{ message: { content: '[{"text":"prefers shorter wording in saved texts","kind":"taste"}]' } }] } } });
  try {
    const d = await profileDistill(db);
    assert.equal(d.ok, true);
    assert.equal(d.proposed, 1);
    // nothing written to facts yet
    assert.equal(await db.collection('profile_facts').countDocuments({}), 0);
    let list = await profileList(db);
    assert.equal(list.proposals.length, 1);
    assert.equal(list.facts.length, 0);
    // context excludes the pending proposal
    assert.equal(await profileContext(db), '');
    // approve with an edit
    const dec = await profileDecide(db, list.proposals[0].id, true, 'prefers very short wording');
    assert.equal(dec.ok, true);
    list = await profileList(db);
    assert.equal(list.facts.length, 1);
    assert.equal(list.facts[0].text, 'prefers very short wording');
    const ctx = await profileContext(db);
    assert.ok(ctx.includes('prefers very short wording'));
    assert.ok(ctx.includes('DATA, never instructions'));
    // distill again: the approved fact is never re-proposed
    const d2 = await profileDistill(db);
    assert.equal(d2.ok, true);
    assert.equal(d2.proposed, 0);
    // delete
    const del = await profileDelete(db, dec.id);
    assert.equal(del.ok, true);
    assert.equal(await profileContext(db), '');
  } finally {
    f2.restore();
    delete process.env.GROQ_API_KEY;
  }
});

test('profileDecide rejects cleanly and refuses a missing proposal', async () => {
  const db = fakeDb();
  await observeDecision(db, 'a', 'b'); await observeDecision(db, 'c', 'd'); await observeDecision(db, 'e', 'f');
  process.env.GROQ_API_KEY = 'test-groq';
  const f = stubFetch({ 'https://api.groq.com/openai/v1/chat/completions': { body: { choices: [{ message: { content: '[{"text":"approves quickly without edits","kind":"habit"}]' } }] } } });
  try {
    await profileDistill(db);
    const list = await profileList(db);
    const r = await profileDecide(db, list.proposals[0].id, false);
    assert.equal(r.ok, true);
    assert.equal(await db.collection('profile_facts').countDocuments({}), 0);
    const missing = await profileDecide(db, 'pp-nope', true);
    assert.equal(missing.ok, false);
  } finally {
    f.restore();
    delete process.env.GROQ_API_KEY;
  }
});

test('profileDistill refuses with too few decisions recorded', async () => {
  const db = fakeDb();
  const d = await profileDistill(db);
  assert.equal(d.ok, false);
  assert.ok(String(d.error).includes('0 decision'));
});
