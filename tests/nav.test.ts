import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESTS } from '../src/lib/nav.ts';

const EXPECTED: Record<string, string[]> = {
  home: [],
  work: ['PROJECTS', 'GOALS', 'CRM', 'TASKS & ROUTINES', 'RUNS', 'PULL REQUESTS', 'ACTIVITY'],
  chat: [],
  library: ['FILES', 'MEMORY & KNOWLEDGE', 'WIKI', 'HELPERS', 'TOOLS (MCP)'],
  settings: ['PROVIDERS', 'ACCESS CENTER', 'USAGE', 'DEVICES & ACCESS', 'SECURITY & AUDIT', 'GOOGLE', 'PREFERENCES', 'HELP'],
};
const ARABIC = /[\u0600-\u06FF]/;

test('every sub-menu item is still there, in its own tab', () => {
  assert.deepEqual(DESTS.map((d) => d.id), ['home', 'work', 'chat', 'library', 'settings']);
  for (const d of DESTS) assert.deepEqual(d.sections.map((s) => s.label), EXPECTED[d.id], `sections changed in ${d.id}`);
});

test('section ids are unique across all tabs, so the sidebar can never show the wrong panel', () => {
  const ids = DESTS.flatMap((d) => d.sections.map((s) => s.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 20);
});

test('every section has an English label and a one-line description', () => {
  for (const d of DESTS) for (const s of d.sections) {
    assert.match(s.label, /^[A-Z0-9 &().]+$/, `label not HUD style: ${s.label}`);
    assert.ok(s.desc.trim().length >= 8, `no description: ${s.label}`);
    assert.ok(!ARABIC.test(s.label) && !ARABIC.test(s.desc), `not English: ${s.label}`);
  }
});

test('home and chat have no sidebar items, the other three do', () => {
  assert.equal(DESTS.find((d) => d.id === 'home')!.sections.length, 0);
  assert.equal(DESTS.find((d) => d.id === 'chat')!.sections.length, 0);
  for (const id of ['work', 'library', 'settings']) assert.ok(DESTS.find((d) => d.id === id)!.sections.length > 0);
});
