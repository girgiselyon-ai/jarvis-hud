import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canClaimDone, fromOutcome, newReceiptId, receiptLine, type ReceiptState } from '../src/lib/receipts';

test('only a confirmed outcome maps to SUCCEEDED', () => {
  assert.equal(fromOutcome({ status: 'executed' }), 'SUCCEEDED');
  assert.equal(fromOutcome({ status: 'failed' }), 'FAILED');
  assert.equal(fromOutcome({ status: 'awaiting_confirmation' }), 'WAITING APPROVAL');
  assert.equal(fromOutcome({ status: 'something new' }), 'UNKNOWN');
});

test('nothing may claim the action happened without a SUCCEEDED receipt', () => {
  const states: ReceiptState[] = ['PROPOSED', 'WAITING APPROVAL', 'RUNNING', 'FAILED', 'CANCELLED', 'UNKNOWN'];
  for (const s of states) assert.equal(canClaimDone(s), false, s);
  assert.equal(canClaimDone('SUCCEEDED'), true);
});

test('receipt ids are unique and stable in shape', () => {
  const a = newReceiptId(1000);
  const b = newReceiptId(1000);
  assert.notEqual(a, b);
  assert.match(a, /^EXEC-[a-z0-9]+-[a-z0-9]+$/);
});

test('a receipt line names the action, the state and the id', () => {
  const line = receiptLine({ id: 'EXEC-abc-1', action: 'open file', state: 'FAILED', detail: 'viewer did not confirm' });
  assert.equal(line, 'EXEC: OPEN FILE · FAILED · EXEC-abc-1 · viewer did not confirm');
});
