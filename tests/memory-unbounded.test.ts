import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const core = read('../api/_lib/core.ts');
const profile = read('../api/_lib/profile.ts');
const companion = read('../api/companion.ts');
const panel = read('../src/components/CoreMemoryPanel.tsx');
const planets = read('../src/lib/planets.ts');

test('nothing caps how many memories are stored', () => {
  assert.ok(!/MAX_ENTRIES/.test(core), 'the 100-entry cap is gone');
  assert.ok(!/core memory is full/.test(core), 'saving is never refused for being full');
  assert.ok(!/MAX_FACTS/.test(profile), 'the 60-fact profile cap is gone');
  assert.ok(!/profile is full/.test(profile), 'a profile fact is never refused for being full');
  assert.ok(!/\/100|\/60/.test(panel), 'the panel shows a count, not a fraction of a limit');
  assert.ok(!/\/100/.test(planets), 'the memory planet shows a count, not a cap');
});

test('the list pages instead of loading everything, with a search and a category filter', () => {
  assert.ok(/export async function coreList\(db: any, opts/.test(core), 'the list takes paging options');
  assert.ok(/nextCursor/.test(core), 'it hands back a cursor for the next page');
  assert.ok(/countDocuments\(base\)/.test(core), 'the total is counted for the query, not the page');
  assert.ok(/\.limit\(limit \+ 1\)/.test(core), 'one extra row tells it whether a next page exists');
  assert.ok(/sort\(\{ importance: -1, at: -1, _id: -1 \}\)/.test(core), 'the order is stable across pages');
  assert.ok(/category: b\.category/.test(companion) && /cursor: b\.cursor/.test(companion), 'the API passes the page through');
  assert.ok(/LOAD MORE/.test(panel), 'the surface can load the next page');
  assert.ok(/Search memory/.test(panel), 'the surface has a search');
});

test('the one number that stays is the prompt budget, and it says so', () => {
  assert.ok(/export const CONTEXT_CHARS = 1800/.test(core), 'the prompt block is still bounded');
  assert.ok(/size capped/.test(core), 'and the reason is written next to it');
  assert.ok(/export const MAX_TEXT = 500/.test(core), 'a single entry is still a line, not a document');
});
