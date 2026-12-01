import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../api/_lib/gworkspace.ts', import.meta.url), 'utf8');
test('calendar writes never notify guests and never accept attendees', () => {
  assert.doesNotMatch(src, /attendees:/);
  assert.match(src, /events\?sendUpdates=none/);
  assert.match(src, /sendUpdates=none&fields/);
  assert.match(src, /other guests/);
});
