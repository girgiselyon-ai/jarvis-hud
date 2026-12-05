import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { isCosmosOnly, setCosmosOnly, subscribeCosmosOnly } = await import('../src/lib/cosmosMode.ts');

test('the planets are the main surface until CLASSIC is chosen, and the choice survives a reload', () => {
  assert.equal(isCosmosOnly(), true, 'a fresh browser starts in the cosmos');
  let hits = 0;
  const off = subscribeCosmosOnly(() => { hits += 1; });
  setCosmosOnly(false);
  assert.equal(isCosmosOnly(), false);
  assert.equal(store.get('jarvis.cosmos.only'), 'classic');
  assert.equal(hits, 1, 'listeners hear the change so the nav comes back at once');
  setCosmosOnly(true);
  assert.equal(store.get('jarvis.cosmos.only'), 'cosmos');
  assert.equal(hits, 2);
  off();
  setCosmosOnly(false);
  assert.equal(hits, 2, 'an unsubscribed listener is not called');
});
