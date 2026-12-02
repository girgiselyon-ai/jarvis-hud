// Stage 16: the voice speaks what the HUD only shows as chips - the one
// clarifying question and a note when a claim went unconfirmed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spokenReply } from '../src/lib/speak.ts';

test('a plain reply is spoken unchanged', () => {
  assert.equal(spokenReply('The answer is 42.'), 'The answer is 42.');
  assert.equal(spokenReply('The answer is 42.', { flags: [] }), 'The answer is 42.');
});

test('the one clarifying question is spoken aloud (never silent in voice)', () => {
  const r = spokenReply('I can hold a table, but the day matters.', { flags: [], question: 'Thursday or Friday evening?' });
  assert.equal(r, 'I can hold a table, but the day matters. Thursday or Friday evening?');
  // Question with no body text still speaks.
  assert.equal(spokenReply('', { flags: [], question: 'لمين بالظبط؟' }), 'لمين بالظبط؟');
});

test('an unconfirmed claim gets one spoken honesty note, in the reply language', () => {
  const en = spokenReply('Done, I saved it.', { flags: ['a save/store claim'] });
  assert.match(en, /not confirmed by any tool/);
  const ar = spokenReply('تمام، حفظته.', { flags: ['a save/store claim'] });
  assert.match(ar, /مش متأكدة من أي أداة/);
});

test('question and flag compose: flag note first, question last', () => {
  const r = spokenReply('I saved the draft.', { flags: ['a save/store claim'], question: 'Want it in Drive or on the device?' });
  assert.ok(r.indexOf('not confirmed') < r.indexOf('Want it in Drive or on the device?'));
});
