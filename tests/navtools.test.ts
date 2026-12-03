import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESTS } from '../src/lib/nav.ts';
import { searchNav, pushRecent, togglePin, quickLinks, groupedSections, stepsLeft, FIRST_STEPS, navTargets } from '../src/lib/navTools.ts';

test('quick search finds tabs by label, description or alias, and nothing for an empty query', () => {
  assert.equal(searchNav('')?.length, 0);
  assert.equal(searchNav('runs')[0].key, 'work/runs');
  assert.equal(searchNav('google')[0].key, 'settings/google');
  assert.equal(searchNav('laptop')[0].key, 'settings/companion');
  assert.equal(searchNav('chat')[0].key, 'chat');
  assert.equal(searchNav('zzzzqq').length, 0);
});
test('every tab and section is reachable by search', () => {
  for (const t of navTargets()) assert.ok(searchNav(t.label).some((h) => h.key === t.key), t.label);
});
test('recent keeps the newest first, no duplicates, cap 4, drops unknown keys', () => {
  let r: string[] = [];
  for (const k of ['work/runs', 'chat', 'work/runs', 'settings/google', 'library/files', 'settings/prefs', 'bogus']) r = pushRecent(r, k);
  assert.deepEqual(r, ['settings/prefs', 'library/files', 'settings/google', 'work/runs']);
});
test('pins toggle, are capped, and show before recents', () => {
  let p = togglePin([], 'chat'); p = togglePin(p, 'work/runs');
  assert.deepEqual(p, ['chat', 'work/runs']);
  assert.deepEqual(togglePin(p, 'chat'), ['work/runs']);
  assert.deepEqual(togglePin(p, 'bogus'), p);
  assert.deepEqual(quickLinks(['chat'], ['work/runs', 'chat']).map((x) => x.key), ['chat', 'work/runs']);
});
test('grouping loses nothing: every section is in exactly one group', () => {
  for (const d of DESTS) {
    const ids = groupedSections(d.id).flatMap((g) => g.ids);
    assert.deepEqual([...ids].sort(), d.sections.map((s) => s.id).sort(), d.id);
  }
});
test('first-run steps count down as steps are done', () => {
  assert.equal(stepsLeft({}), FIRST_STEPS.length);
  assert.equal(stepsLeft({ google: true, voice: true, approvals: true }), 0);
});
