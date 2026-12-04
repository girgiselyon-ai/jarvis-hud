import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { conflictBetween, findConflicts, conflictLine } from '../api/_lib/data/memory-conflicts.ts';
import { coreAdd, coreList, corePropose } from '../api/_lib/core.ts';

const row = (id: string, text: string, category = 'personal', source = 'user') => ({ _id: id, text, category, source });

test('a flipped negation is a conflict', () => {
  const why = conflictBetween(row('a', 'I drink coffee every morning'), row('b', 'I do not drink coffee every morning'));
  assert.equal(why, 'one says not, the other says it is so');
});

test('a different number is a conflict', () => {
  const why = conflictBetween(row('a', 'The flat rent is 3000 a month'), row('b', 'The flat rent is 3500 a month'));
  assert.match(String(why), /different numbers: 3000 against 3500/);
});

test('a different value in the same statement is a conflict', () => {
  const why = conflictBetween(row('a', 'Prefers tea'), row('b', 'Prefers coffee'));
  assert.match(String(why), /different value in the same statement: tea against coffee/);
});

test('unrelated statements are not a conflict', () => {
  assert.equal(conflictBetween(row('a', 'Prefers tea'), row('b', 'Lives in Suez')), null);
  assert.equal(conflictBetween(row('a', 'The dog is called Lucy'), row('b', 'Works from home on Sunday')), null);
});

test('the same statement twice is not a conflict, and neither is a different category', () => {
  assert.equal(conflictBetween(row('a', 'Prefers tea'), row('b', 'Prefers tea')), null);
  assert.equal(conflictBetween(row('a', 'Prefers tea', 'personal'), row('b', 'Prefers coffee', 'general')), null);
});

test('an entry never conflicts with itself', () => {
  const one = row('a', 'Prefers tea');
  assert.equal(conflictBetween(one, { ...one, text: 'Prefers coffee' }), null);
});

test('a conflict says who the other entry came from', () => {
  const rows = [row('a', 'The flat rent is 3000 a month', 'personal', 'google')];
  const found = findConflicts(rows, { text: 'The flat rent is 3500 a month', category: 'personal' });
  assert.equal(found.length, 1);
  assert.equal(found[0].withId, 'a');
  assert.equal(found[0].trust, 'untrusted');
  assert.match(conflictLine(found[0]), /IN TENSION WITH "The flat rent is 3000 a month"/);
});

test('saving something in tension still saves it, and says what it is in tension with', async () => {
  const db = fakeDb();
  const a: any = await coreAdd(db, { text: 'I drink coffee every morning', category: 'personal' });
  assert.equal(a.ok, true);
  assert.deepEqual(a.conflicts, []);
  const b: any = await coreAdd(db, { text: 'I do not drink coffee every morning', category: 'personal' });
  assert.equal(b.ok, true);
  assert.equal(b.conflicts.length, 1);
  assert.equal(b.conflicts[0].withId, a.id);
  assert.equal((await coreList(db)).entries.length, 2);
});

test('a proposal carries what it would contradict before he decides', async () => {
  const db = fakeDb();
  await coreAdd(db, { text: 'Prefers tea', category: 'preference' });
  const p: any = await corePropose(db, { kind: 'add', text: 'Prefers coffee', category: 'preference' });
  assert.equal(p.ok, true);
  assert.equal(p.conflicts.length, 1);
  const listed: any = await coreList(db);
  assert.equal(listed.proposals[0].conflicts.length, 1);
  assert.equal(listed.proposals[0].conflicts[0].why, 'a different value in the same statement: tea against coffee');
});

test('opposite feelings about the same thing are a conflict, typos and all (his coffee case)', () => {
  const why = conflictBetween(row('a', 'Hates coffee', 'preference'), row('b', 'Loves coffee', 'preference'));
  assert.match(String(why), /opposite feelings/);
  // His exact case: the saved entry carries a typo in the subject word.
  assert.match(String(conflictBetween(row('a', 'Hates coffe', 'preference'), row('b', 'Loves coffee', 'preference')) ?? ''), /opposite feelings/);
  assert.match(String(conflictBetween(row('a', 'Prefers coffee', 'preference'), row('b', 'Dislikes coffee', 'preference')) ?? ''), /opposite feelings/);
  // "do not like" is against it, exactly like "hate".
  assert.match(String(conflictBetween(row('a', 'Does not like coffee', 'preference'), row('b', 'Loves coffee', 'preference')) ?? ''), /opposite feelings/);
  // Arabic, first person and the third person the learner writes.
  assert.match(String(conflictBetween(row('a', 'بكره القهوة', 'preference'), row('b', 'بحب القهوة', 'preference')) ?? ''), /opposite feelings/);
  assert.match(String(conflictBetween(row('a', 'يحب القهوة', 'preference'), row('b', 'يكره القهوة', 'preference')) ?? ''), /opposite feelings/);
  // The same feeling twice, or a feeling about a different thing, is not a conflict.
  assert.equal(conflictBetween(row('a', 'Loves coffee', 'preference'), row('b', 'Loves coffee', 'preference')), null);
  assert.equal(conflictBetween(row('a', 'Hates coffee', 'preference'), row('b', 'Loves tea', 'preference')), null);
  assert.equal(conflictBetween(row('a', 'Hates coffee', 'preference'), row('b', 'Loves the coffee machine', 'preference')), null);
  assert.equal(conflictBetween(row('a', 'Hates coffee', 'preference'), row('b', 'Lives in Suez', 'preference')), null);
});

test('a fact saved in project memory is compared against a core proposal (his coffee case across stores)', async () => {
  const db = fakeDb();
  // The first fact went in through remember_fact in a project chat: it lives in `memories`, not in core_memory.
  await db.collection('memories').insertOne({ _id: 'm1', projectId: 'p1', text: 'Hates coffee', category: 'preferences', at: new Date().toISOString() });
  const r: any = await corePropose(db, { kind: 'add', text: 'Loves coffee', category: 'preference' });
  assert.equal(r.ok, true);
  assert.equal(r.conflicts.length, 1, JSON.stringify(r));
  assert.match(String(r.conflicts[0].why), /opposite feelings/);
  // And the entry itself reports the same tension when it is saved straight into core.
  const added: any = await coreAdd(db, { text: 'Loves coffee', category: 'preference' });
  assert.equal(added.conflicts.length, 1);
});
