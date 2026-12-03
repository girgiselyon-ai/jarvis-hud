import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentHash, entryHash, planCatalogSync, type SyncItem } from '../src/lib/catalog-sync.ts';
import type { CatalogEntry } from '../src/lib/projects.ts';

const entry = (over: Partial<CatalogEntry> = {}): CatalogEntry => ({
  catalogId: 'cat-1', kind: 'skill', name: 'SKILL ONE', summary: 'one', description: 'do one thing',
  source: 'base', license: 'internal', ...over,
});
const item = (over: Partial<SyncItem> = {}): SyncItem => ({
  id: 'i1', kind: 'skill', name: 'SKILL ONE', summary: 'one', description: 'do one thing',
  source: 'base', license: 'internal', catalogId: 'cat-1', ...over,
});

test('contentHash is stable and sensitive', () => {
  assert.equal(contentHash(['a', 'b']), contentHash(['a', 'b']));
  assert.notEqual(contentHash(['a', 'b']), contentHash(['a', 'c']));
});

test('an unchanged imported item is kept, not updated', () => {
  const e = entry();
  const it = item({ catalogRev: entryHash(e) });
  const plan = planCatalogSync([it], [e]);
  assert.deepEqual(plan.keep, ['i1']);
  assert.equal(plan.update.length + plan.remove.length, 0);
});

test('a changed catalog entry updates the item in place with the new rev', () => {
  const old = entry();
  const it = item({ catalogRev: entryHash(old) });
  const fresh = entry({ description: 'do one thing better' });
  const plan = planCatalogSync([it], [fresh]);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].id, 'i1');
  assert.equal(plan.update[0].rev, entryHash(fresh));
  assert.equal(plan.remove.length, 0);
});

test('an entry that left the catalog is removed when the copy is uncustomized', () => {
  const e = entry();
  const it = item({ catalogRev: entryHash(e) });
  const plan = planCatalogSync([it], []);
  assert.deepEqual(plan.remove.map((r) => r.id), ['i1']);
});

test('a hand-edited copy follows the sync like any other (Elyon 2026-12-03: his edits were experiments)', () => {
  const e = entry();
  const custom = item({ catalogRev: entryHash(e), description: 'my own edit' });
  const gone = planCatalogSync([custom], []);
  assert.equal(gone.remove.length, 1, 'a dropped entry is removed even if he edited the copy');
  const changed = planCatalogSync([custom], [e]);
  assert.equal(changed.update.length, 1, 'an edited copy normalizes back to the catalog text');
});

test('legacy imports without a rev update once and gain a rev', () => {
  const fresh = entry({ description: 'v2 text' });
  const legacy = item(); // no catalogRev
  const plan = planCatalogSync([legacy], [fresh]);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].rev, entryHash(fresh));
});

test('user-created items (no catalogId) are never touched', () => {
  const mine = item({ catalogId: undefined, catalogRev: undefined, name: 'MY OWN' });
  const plan = planCatalogSync([mine], []);
  assert.equal(plan.update.length + plan.remove.length, 0);
});

test('roster agents update in place but are never auto-removed', () => {
  const rosterEntry = entry({ catalogId: 'roster-copywriter', kind: 'agent', name: 'Copywriter' });
  const agent = item({ catalogId: 'roster-copywriter', kind: 'agent', name: 'Copywriter', catalogRev: entryHash(rosterEntry) });
  const dropped = planCatalogSync([agent], []);
  assert.equal(dropped.remove.length, 0);
  assert.deepEqual(dropped.keep, ['i1']);
  const changed = planCatalogSync([agent], [{ ...rosterEntry, summary: 'better summary' }]);
  assert.equal(changed.update.length, 1);
});
