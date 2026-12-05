import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the per-turn chat cap the gateway reads can actually be saved, and has a field to save it from', () => {
  const net = read('api/network.ts');
  const setGlobal = net.slice(net.indexOf("action === 'set_global'"), net.indexOf("action === 'registry_add'"));
  assert.ok(setGlobal.includes('chatTurnCapUsd'), 'set_global writes the per-turn cap');
  const panel = read('src/components/NetworkPanel.tsx');
  assert.ok(panel.includes("editGlobal({ chatTurnCapUsd"), 'the network panel has a field for it');
  assert.ok(panel.includes("editGlobal({ globalMonthlyLimitUsd"), 'and one for the global monthly cap the gateway now enforces');
  assert.ok(!panel.includes('There is no shared pool'), 'the panel no longer claims there is no shared ceiling');
});
