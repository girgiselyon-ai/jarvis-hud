// His coffee case: "i hate coffe" was answered from chat alone, with no memory tool call, and the reply
// still sounded as if it had been kept. A sentence that states a preference has to reach memory first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStatementNote, PREFERENCE_STATEMENT_RE } from '../api/chat.ts';

test('a stated preference carries the memory rule into the turn', () => {
  for (const s of ['i hate coffe', 'I really love coffee', "remember that I hate coffee", 'بحب القهوة', 'بكره القهوة', 'افتكر إني مش بحب القهوة']) {
    assert.ok(PREFERENCE_STATEMENT_RE.test(s), `should read as a preference: ${s}`);
    assert.match(memoryStatementNote(s), /MEMORY STATEMENT RULE/);
    assert.match(memoryStatementNote(s), /remember_fact/);
  }
});

test('an ordinary question or command is left alone', () => {
  for (const s of ['what time is it', 'open the files tab', 'kam el sa3a', 'اعمل بيلد للمشروع']) {
    assert.equal(memoryStatementNote(s), '', `must not add the memory rule: ${s}`);
  }
});
