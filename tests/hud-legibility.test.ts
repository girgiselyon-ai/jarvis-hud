// The new information layer has to be readable at a glance: the approval card's cost, chain and hash, and
// the STEPS and SOURCE lines under a reply. These are source checks: the size class and the readable colour
// token are asserted in the markup, so a later tidy-up cannot quietly shrink them back to the footnote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const rd = (f: string) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), 'utf8');

test('the approval card leads with the amount, then the facts, all at the readable colour', () => {
  const card = rd('ApprovalCard.tsx');
  // The amount is the largest line on the card.
  assert.match(card, /font-orbitron text-\[15px\] font-bold[^>]*>\{amount\}/);
  // Facts (chain, why, your decision) and the hash are readable, never the dim footnote colour.
  assert.match(card, /facts\.map/);
  assert.match(card, /text-\[var\(--text-main\)\] break-words/);
  assert.match(card, /text-\[10px\] text-\[var\(--text-soft\)\] break-all[^>]*>hash /);
  // The owner's own decision is on the card when one is known.
  assert.match(card, /DECIDED/);
  assert.match(card, /decision\.verdict/);
  // Nothing auto-approves and REJECT is never hidden.
  assert.match(card, />REJECT</);
  assert.doesNotMatch(card, /useEffect|setTimeout|autoApprove|approveAll/i);
});

test('the media approval passes the cost and the chain as readable rows, not buried in one dim sentence', () => {
  const media = rd('MediaPanel.tsx');
  assert.match(media, /amount=\{money\(j\.estimateUsd\)\}/);
  assert.match(media, /label: 'CHAIN'/);
  assert.match(media, /label: 'WHY'/);
  assert.match(media, /label: 'YOUR DECISION'/);
});

test('STEPS and SOURCE under a reply are set at the readable size and colour', () => {
  for (const f of ['HomeChat.tsx', 'ConversationsPanel.tsx']) {
    const s = rd(f);
    const line = (label: string) => new RegExp(`text-\\[10px\\][^"]*"[^>]*>\\s*<b[^>]*>${label} \\/\\/`);
    assert.match(s, line('STEPS'), `${f} STEPS`);
    assert.match(s, line('SOURCE'), `${f} SOURCE`);
    assert.match(s, /text-\[var\(--text-soft\)\]/, `${f} readable colour`);
    const small = (label: string) => new RegExp(`text-\\[89px\\][^"]*"[^>]*>\\s*<b[^>]*>${label} \\/\\/`);
    assert.doesNotMatch(s, small('STEPS'), `${f} STEPS is not the 8px footnote`);
    assert.doesNotMatch(s, small('SOURCE'), `${f} SOURCE is not the 8px footnote`);
  }
});

test('the readable second level exists in every theme', () => {
  const css = readFileSync(new URL('../src/styles/hud.css', import.meta.url), 'utf8');
  const soft = css.match(/--text-soft:/g) ?? [];
  const dim = css.match(/--text-dim:/g) ?? [];
  assert.ok(dim.length >= 4, 'every theme defines --text-dim');
  assert.equal(soft.length, dim.length, 'and every theme defines --text-soft beside it');
});
