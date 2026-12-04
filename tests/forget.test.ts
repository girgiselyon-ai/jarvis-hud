// A request to forget something in plain words has to find every entry it names - in project memory and in
// the profile - and it must never delete anything by itself. These tests cover the matching (his coffee
// case, misspellings, Arabic, the feeling in the request) and the honesty rule that a reply may not claim
// the deletion before he has pressed CONFIRM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForgetQuery, forgetMatches } from '../api/_lib/data/forget.ts';
import { auditClaims, honestyPass } from '../api/_lib/honesty.ts';

const facts = [
  { _id: 'f1', text: 'Hates coffee' },
  { _id: 'f2', text: 'Elyon loves coffee in the morning' },
  { _id: 'f3', text: 'Prefers tea over everything else' },
  { _id: 'f4', text: 'Has two dogs, Lucy and Rex' },
];
const ids = (rows: Array<{ _id: string }>) => rows.map((r) => r._id);

test('his coffee case: "everything saying I hate coffee" finds the entry against coffee only', () => {
  const q = 'delete everything saying I hate coffee';
  assert.deepEqual(parseForgetQuery(q), { subject: ['coffee'], feeling: -1 });
  const hits = forgetMatches(facts, q);
  assert.deepEqual(ids(hits.map((h) => h.row)), ['f1']);
  assert.match(hits[0].why, /about coffee, and against it/);
  // The opposite entry is never on the list.
  assert.ok(!hits.some((h) => h.row.text.includes('loves')));
});

test('a misspelling and the Arabic article do not hide an entry', () => {
  assert.deepEqual(ids(forgetMatches(facts, 'forget what says i hate coffe').map((h) => h.row)), ['f1']);
  const arabic = [
    { _id: 'a1', text: 'بيكره القهوة' },
    { _id: 'a2', text: 'بيحب القهوة' },
    { _id: 'a3', text: 'عنده كلبين' },
  ];
  assert.deepEqual(ids(forgetMatches(arabic, 'امسح كل حاجة بتقول إني بكره القهوة').map((h) => h.row)), ['a1']);
});

test('a request that names no feeling lists every entry about the thing', () => {
  const hits = forgetMatches(facts, 'forget everything about coffee');
  assert.deepEqual(ids(hits.map((h) => h.row)).sort(), ['f1', 'f2']);
  // A request that names no thing at all matches nothing: it cannot become a card that deletes guesses.
  assert.deepEqual(forgetMatches(facts, 'delete everything'), []);
  assert.deepEqual(forgetMatches(facts, ''), []);
  // Profile rows have the same shape, so the same request covers them.
  assert.deepEqual(ids(forgetMatches([{ _id: 'p1', text: 'Dislikes coffee after lunch' }], 'forget what I hate about coffee').map((h) => h.row)), ['p1']);
});

test('the forget tool never backs a deletion claim: only the CONFIRM press deletes', () => {
  const claim = 'Deleted the coffee entries.';
  // The tool answers "awaiting_confirmation": nothing was deleted, so the claim is flagged.
  const parked = [{ role: 'user', parts: [{ functionResponse: { name: 'forget_fact', response: { status: 'awaiting_confirmation' } } }] }];
  assert.equal(honestyPass(claim, parked).flags.length, 1);
  // Even a tool that "ran" cannot back it: forget_fact only ever parks the card.
  assert.deepEqual(auditClaims(claim, ['forget_fact'], ['forget_fact']), ['a delete/remove claim']);
});
