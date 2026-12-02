// Stage 14: smart clarification. The QUESTION line is lifted into HUD metadata,
// and it composes with the stage-13 SOURCE line (question always last).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestionLine, CLARIFICATION_RULE } from '../api/_lib/clarify.ts';
import { parseSourceLine } from '../api/_lib/honesty.ts';

test('the trailing QUESTION line is extracted and stripped from the visible text', () => {
  const r = parseQuestionLine('I can book that, but the date matters.\nQUESTION: Which day works for you, Thursday or Friday?');
  assert.equal(r.text, 'I can book that, but the date matters.');
  assert.equal(r.question, 'Which day works for you, Thursday or Friday?');
  // No question line: untouched.
  const plain = parseQuestionLine('Here is the full answer.');
  assert.equal(plain.text, 'Here is the full answer.');
  assert.equal(plain.question, null);
  // Arabic questions parse too.
  const ar = parseQuestionLine('ممكن أبعته، بس محتاج تأكيد.\nQUESTION: أبعته لمين بالظبط؟');
  assert.equal(ar.question, 'أبعته لمين بالظبط؟');
});

test('SOURCE then QUESTION: both parse, in that order, leaving clean text', () => {
  const raw = 'The fare is $220.\nSOURCE: web page example.com\nQUESTION: Shall I hold the 7:40 one?';
  const q = parseQuestionLine(raw);
  assert.equal(q.question, 'Shall I hold the 7:40 one?');
  const s = parseSourceLine(q.text);
  assert.equal(s.source, 'web page example.com');
  assert.equal(s.text, 'The fare is $220.');
});

test('a QUESTION mention mid-text (not the final line) is left alone', () => {
  const mid = parseQuestionLine('QUESTION: early line\nAnd the actual answer continues here.');
  assert.equal(mid.question, null);
});

test('the rule demands exactly one question and forbids guessing load-bearing gaps', () => {
  assert.match(CLARIFICATION_RULE, /exactly ONE question/);
  assert.match(CLARIFICATION_RULE, /do not guess/);
  assert.match(CLARIFICATION_RULE, /QUESTION:/);
  assert.match(CLARIFICATION_RULE, /NOT load-bearing/);
});
