import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conflictBetween, ambiguousCandidates, ambiguityNote } from '../api/_lib/data/memory-conflicts.ts';

const row = (id: string, text: string, category = 'personal', source = 'user') => ({ _id: id, text, category, source });
const why = (a: string, b: string) => conflictBetween(row('a', a), row('b', b));

// Every kind of contradiction the code decides on its own. One test per kind, so a kind that stops working
// is named instead of hiding inside a bigger test.
const KINDS: Array<[string, string, string, RegExp]> = [
  ['polarity', 'I love coffee', 'I hate coffee', /opposite feelings about the same thing/],
  ['negation', 'I drink coffee every morning', 'I do not drink coffee every morning', /one says not, the other says it is so/],
  ['number', 'The flat rent is 3000 a month', 'The flat rent is 3500 a month', /different numbers: 3000 against 3500/],
  ['time', 'The meeting is on Monday', 'The meeting is on Tuesday', /a different time for the same thing/],
  ['frequency', 'I go to the gym daily', 'I go to the gym weekly', /a different frequency for the same habit/],
  ['possession', 'He has a car', 'He sold the car', /one says he has it, the other says it is gone/],
  ['allergy', 'He is allergic to peanuts', 'He eats peanuts', /one says he cannot have it, the other says he has it/],
  ['open/closed', 'The shop is open on Friday', 'The shop is closed on Friday', /one says open, the other says closed/],
  ['place', 'He lives in Suez', 'He lives in Cairo', /a different place for the same thing: suez against cairo/],
  ['name', 'The dog is called Lucy', 'The dog is called Max', /a different name for the same thing: lucy against max/],
  ['value', 'Prefers tea', 'Prefers coffee', /a different value in the same statement: tea against coffee/],
  ['two answers', 'The flat is on the third floor', 'The flat is on the fifth floor', /two different answers about the same thing: third against fifth/],
];

for (const [kind, a, b, pattern] of KINDS) {
  test(`kind ${kind}: a contradiction is flagged with its reason`, () => {
    const found = why(a, b);
    assert.ok(found, `${kind} should be flagged`);
    assert.match(String(found), pattern);
    // The same pair the other way round is the same contradiction, worded from the other side.
    const back = why(b, a);
    assert.ok(back, `${kind} should be flagged whichever side is the new entry`);
    assert.equal(String(back).split(':')[0], String(found).split(':')[0], 'the same kind, worded from the other side');
  });
}

// The other half of the work: everything that must NOT be flagged. A detector that cries wolf is worse than none.
const SAFE: Array<[string, string, string]> = [
  ['the same statement twice', 'Prefers tea', 'Prefers tea'],
  ['an elaboration', 'I drink coffee', 'I drink coffee every morning'],
  ['different subjects', 'Prefers tea', 'Lives in Suez'],
  ['a past account of how it used to be', 'I used to drink coffee', 'I drink coffee'],
  ['a statement about another person', 'My brother hates coffee', 'I love coffee'],
  ['a different attribute of the same thing', 'The flat rent is 3000 a month', 'The flat is on the third floor'],
  ['a different action on the same subject', 'He lives in Suez', 'He works in Cairo'],
  ['two numbers that are both true of different things', 'The car costs 3000', 'The laptop costs 9000'],
];

for (const [name, a, b] of SAFE) {
  test(`no false alarm: ${name}`, () => {
    assert.equal(why(a, b), null);
  });
}

test('a misspelling of the same word still meets it', () => {
  const found = why('I love coffe', 'I hate coffee');
  assert.match(String(found), /opposite feelings about the same thing \(coffe\)/);
});

test('different categories are different statements, except opposite feelings about the same thing', () => {
  assert.equal(conflictBetween(row('a', 'Prefers tea', 'personal'), row('b', 'Prefers coffee', 'general')), null);
  assert.ok(conflictBetween(row('a', 'I love coffee', 'personal'), row('b', 'I hate coffee', 'general')));
});

test('code hands the pairs it cannot settle to the model, and only those', () => {
  const rows = [row('a', 'I work at the Suez office'), row('b', 'Prefers tea'), row('c', 'I love coffee'), row('d', 'I work at the Cairo office', 'general')];
  const cands = ambiguousCandidates(rows, { text: 'I work in the Suez office', category: 'personal' });
  assert.deepEqual(cands.map((c) => c.withId), ['a'], 'only the same-subject, undecided, same-category entry');
  const note = ambiguityNote(cands);
  assert.match(note, /SAME-SUBJECT ENTRIES TO JUDGE/);
  assert.match(note, /I work at the Suez office/);
  assert.match(note, /Do not invent a tension/);
  assert.equal(ambiguityNote([]), '', 'nothing to judge means no note at all');
});

test('a pair the code already decided is never also sent to the model', () => {
  const rows = [row('a', 'I love coffee')];
  assert.deepEqual(ambiguousCandidates(rows, { text: 'I hate coffee', category: 'personal' }), []);
});
