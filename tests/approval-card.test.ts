import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (f: string) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');
test('the unified approval card never auto-approves and always offers REJECT', () => {
  const card = rd('ApprovalCard.tsx');
  assert.match(card, />REJECT</);
  assert.match(card, /onApprove\}/);
  assert.doesNotMatch(card, /useEffect|setTimeout|autoApprove|approveAll|approve-all/i);
});
test('no approve-all path exists in the drawer or the device queue', () => {
  for (const f of ['NotificationCenter.tsx', 'CompanionPanel.tsx', 'ApprovalCard.tsx']) assert.doesNotMatch(rd(f), /approveAll|approve all|APPROVE ALL/i, f);
});
test('the drawer still sends the exact owning body on APPROVE', () => {
  const s = rd('NotificationCenter.tsx');
  assert.match(s, /const body: Record<string, unknown> = approve \? it\.body/);
});
