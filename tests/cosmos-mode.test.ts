import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
store.set('jarvis.cosmos.only', 'classic');

const { isCosmosOnly, subscribeCosmosOnly, setCosmosOnly } = await import('../src/lib/cosmosMode.ts');
const rd = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('a browser still carrying the old classic flag lands on the cosmos', () => {
  assert.equal(store.get('jarvis.cosmos.only'), 'cosmos', 'the stored flag is cleared on load');
  assert.equal(isCosmosOnly(), true, 'the cosmos is the surface, always');
  setCosmosOnly(false);
  assert.equal(isCosmosOnly(), true, 'nothing can put the old nav back');
  let hits = 0;
  const off = subscribeCosmosOnly(() => { hits += 1; });
  setCosmosOnly(true);
  assert.equal(hits, 0, 'nothing to announce: the answer never changes');
  off();
});

test('CLASSIC and the old quick bar are gone from the app, not just hidden', () => {
  const chart = rd('components/CosmosChart.tsx');
  const app = rd('App.tsx');
  assert.doesNotMatch(chart, /CLASSIC/, 'no CLASSIC toggle');
  assert.doesNotMatch(chart, /setCosmosOnly/, 'nothing can switch the old shell back on');
  assert.doesNotMatch(app, /QuickBar/, 'the quick bar is not rendered');
  assert.doesNotMatch(app, /aria-label="Main destinations"/, 'the old header tabs are not rendered');
});

test('every place in the old navigation still opens from the drawer', () => {
  const app = rd('App.tsx');
  const drawer = rd('components/DestinationDrawer.tsx');
  const view = rd('components/SectionView.tsx');
  assert.match(app, /<DestinationDrawer \/>/, 'the drawer is mounted for every screen');
  assert.match(drawer, /<SectionView view=\{win\.view\} \/>/, 'a destination opens its real panel');
  assert.match(view, /if \(view === 'guide'\)/, 'the last old tab is still reachable');
});
