import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingTitle, requestConfirm, resolveConfirm } from '../src/lib/confirm.ts';

test('a parked action runs only after a human confirm, once', () => {
  let ran = 0;
  const r = requestConfirm('Delete X', 'detail', () => (ran++, 'done'));
  assert.equal(r.parked, true);
  assert.equal(ran, 0);
  assert.equal(pendingTitle(), 'Delete X');
  assert.equal(resolveConfirm(true), 'done');
  assert.equal(ran, 1);
  assert.equal(resolveConfirm(true), 'nothing is waiting');
  assert.equal(ran, 1);
});

test('cancel never runs it, and a second request while one waits is refused', () => {
  let ran = 0;
  requestConfirm('A', 'd', () => (ran++, 'x'));
  const second = requestConfirm('B', 'd', () => (ran++, 'x'));
  assert.equal(second.parked, false);
  assert.equal(resolveConfirm(false), 'cancelled');
  assert.equal(ran, 0);
});
