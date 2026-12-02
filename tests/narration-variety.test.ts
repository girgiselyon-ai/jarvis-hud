import { test } from 'node:test';
import assert from 'node:assert/strict';
import { narrateStep } from '../src/lib/story.ts';

test('narration varies and never repeats the same line twice in a row', () => {
  const seen = new Set<string>();
  let prev = '';
  for (let i = 0; i < 40; i++) {
    const line = narrateStep('Request received', 'x');
    assert.notEqual(line, prev, 'same line twice in a row');
    seen.add(line);
    prev = line;
  }
  assert.ok(seen.size >= 3, `expected several variants, got ${seen.size}`);
});

test('every pool stays honest to the step', () => {
  for (let i = 0; i < 20; i++) {
    assert.equal(narrateStep('Mock brain (no real model called)', ''), ''); // the mock brain is gone: an old trace label gets no narration
    assert.match(narrateStep('Tool: drive_list', 'failed'), /did not (complete|go through)|failed to finish/);
  }
  assert.equal(narrateStep('Something else', ''), '');
});
