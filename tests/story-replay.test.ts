import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialFrameIndex, isAutoStory, spokenSlice } from '../src/lib/story.ts';

test('only the automatic opening story is replay-guarded', () => {
  assert.equal(isAutoStory('live'), true);
  assert.equal(isAutoStory('r:run-1'), false, 'user-picked REPLAY must always play');
  assert.equal(isAutoStory('m0'), false, 'user-picked MOCK scenario must always play');
});

test('a finished automatic story mounts on its completed frame, never replays', () => {
  assert.equal(initialFrameIndex('live', true, 12), 11, 'already played: jump to the completed frame');
  assert.equal(initialFrameIndex('live', false, 12), 0, 'first play: start from the beginning');
});

test('a user-initiated replay starts from the beginning even after the auto story played', () => {
  assert.equal(initialFrameIndex('r:run-1', true, 12), 0);
  assert.equal(initialFrameIndex('m2', true, 12), 0);
});

test('frame index stays valid for an empty story', () => {
  assert.equal(initialFrameIndex('live', true, 0), 0);
});

test('spoken steps are never spoken twice, and a fresh step list resets the counter', () => {
  assert.deepEqual(spokenSlice(0, 5), [0, 5], 'first run: speak all steps');
  assert.deepEqual(spokenSlice(5, 5), [5, 5], 'remount with the same finished steps: nothing to speak');
  assert.deepEqual(spokenSlice(5, 8), [5, 8], 'only genuinely new steps are spoken');
  assert.deepEqual(spokenSlice(7, 3), [0, 3], 'a new shorter step list (new run) resets and speaks in full');
});
