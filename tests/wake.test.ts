import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWake } from '../src/lib/wake-parse.ts';

test('wake word is recognised at the start only', () => {
  assert.deepEqual(parseWake('Jarvis, what is the status'), { hit: true, rest: 'what is the status' });
  assert.deepEqual(parseWake('hey jarvis scan'), { hit: true, rest: 'scan' });
  assert.deepEqual(parseWake('OK Jarvis'), { hit: true, rest: '' });
  assert.deepEqual(parseWake('جارفس شغل المسح'), { hit: true, rest: 'شغل المسح' });
  assert.equal(parseWake('tell jarvis to scan').hit, false);
  assert.equal(parseWake('jarvisson is here').hit, false);
  assert.equal(parseWake('').hit, false);
});
