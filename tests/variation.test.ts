import test from 'node:test';
import assert from 'node:assert/strict';
import { variationNote } from '../api/chat';

test('variation note bans the openings and endings already used and picks a shape', () => {
  const contents = [
    { role: 'user', parts: [{ text: 'hi' }] },
    { role: 'model', parts: [{ text: 'Sure thing, Sir. Systems are nominal. Let me know if you need anything else.' }] },
    { role: 'user', parts: [{ text: 'status' }] },
    { role: 'model', parts: [{ text: 'Sure thing, Sir. All green here. Let me know if you need anything else.' }] },
  ];
  const n = variationNote(contents, () => 0);
  assert.match(n, /Do NOT begin with/);
  assert.match(n, /"Sure thing, Sir\. Systems"/);
  assert.match(n, /"you need anything else\./);
  assert.match(n, /Open with the answer itself/);
  assert.notEqual(variationNote(contents, () => 0.99), n);
});
test('no history means just a shape', () => {
  assert.doesNotMatch(variationNote([], () => 0.5), /Do NOT begin/);
});
