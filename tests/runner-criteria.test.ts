import test from 'node:test';
import assert from 'node:assert';
import { parseStep, criteriaBlock } from '../api/_lib/runner.ts';
import { parseCritique } from '../api/_lib/quality.ts';

test('parseStep: criteria extracted when present, absent otherwise', () => {
  const withC = parseStep('{"action":"search","query":"q","criteria":["covers the topic","has sources"]}');
  assert.equal(withC.ok, true);
  if (withC.ok) assert.deepEqual(withC.criteria, ['covers the topic', 'has sources']);
  // no criteria key at all when the model gave none (old deep-equality contract stands)
  const without = parseStep('{"action":"search","query":"q"}');
  assert.equal(without.ok, true);
  if (without.ok) assert.equal('criteria' in without, false);
});

test('parseStep: criteria capped at 5, junk entries dropped, whitespace trimmed', () => {
  const r = parseStep('{"action":"search","query":"q","criteria":[" a ","","x","y","z","w","v",42,{}]}');
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.criteria, ['a', 'x', 'y', 'z', 'w']);
});

test('parseStep: criteria on a finish reply still validates the action', () => {
  const r = parseStep('{"action":"finish","title":"T","report":"' + 'x'.repeat(30) + '","criteria":["done well"]}');
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.step.action, 'finish');
    assert.deepEqual(r.criteria, ['done well']);
  }
});

test('parseCritique: per-criterion verdicts parsed, absent when not given', () => {
  const withC = parseCritique('{"ok":false,"issues":["thin"],"criteria":[{"item":"has sources","met":false},{"item":"honest","met":true}]}');
  assert.deepEqual(withC, { pass: false, issues: ['thin'], criteria: [{ item: 'has sources', met: false }, { item: 'honest', met: true }] });
  const without = parseCritique('{"ok":true}');
  assert.deepEqual(without, { pass: true, issues: [] });
  // malformed criterion entries are dropped; a verdict with only junk criteria behaves like none
  const junk = parseCritique('{"ok":true,"criteria":[{"item":"x"},{"item":1,"met":true},"no"]}');
  assert.deepEqual(junk, { pass: true, issues: [] });
  assert.equal(parseCritique('not json'), null);
});

test('criteriaBlock: empty without acceptance; judged verdicts; honest unchecked label', () => {
  assert.equal(criteriaBlock({}), '');
  assert.equal(criteriaBlock({ acceptance: [] }), '');
  const judged = criteriaBlock({ acceptance: ['has sources', 'honest'], criteriaResult: [{ item: 'has sources', met: true }], criteriaJudge: 'gemini flash' });
  assert.match(judged, /judged by gemini flash/);
  assert.match(judged, /- \[met\] has sources/);
  assert.match(judged, /- \[unchecked\] honest/);
  const unchecked = criteriaBlock({ acceptance: ['covers the topic'] });
  assert.match(unchecked, /no independent review ran - unchecked/);
  assert.match(unchecked, /- \[unchecked\] covers the topic/);
  const notMet = criteriaBlock({ acceptance: ['accurate'], criteriaResult: [{ item: 'accurate', met: false }], criteriaJudge: 'groq llama' });
  assert.match(notMet, /- \[NOT MET\] accurate/);
});
