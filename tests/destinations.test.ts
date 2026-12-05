import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_DESTS, GROUPS, KNOWN_SECTIONS, VIEWS, findDest, moonsFor, orderedGroups, orderedItems, searchDestinations, RECENT_MS } from '../src/lib/destinations.ts';
import { DESTS } from '../src/lib/nav.ts';
import { PLANET_MOONS, moonsOf } from '../src/lib/planetMoons.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const view = read('../src/components/SectionView.tsx');

test('every destination resolves to a real panel, never a stub', () => {
  for (const v of VIEWS) assert.ok(view.includes(`view === '${v}'`), `${v} is rendered by SectionView`);
  for (const d of ALL_DESTS) assert.ok(KNOWN_SECTIONS.includes(d.view), `${d.id} points at a real section (${d.view})`);
});

test('nothing in the old navigation is left outside the registry', () => {
  const covered = new Set(ALL_DESTS.map((d) => d.view));
  for (const d of DESTS) {
    if (d.id === 'home') continue;
    for (const s of d.sections) assert.ok(covered.has(s.id), `${d.label} / ${s.label} is reachable from the registry`);
    if (d.id === 'chat') assert.ok(covered.has('chat'), 'chat is in the registry');
  }
});

test('three levels, no duplicates, and a child never leaves its parent', () => {
  const ids = new Set<string>();
  for (const d of ALL_DESTS) {
    assert.ok(!ids.has(d.id), `${d.id} appears once`);
    ids.add(d.id);
  }
  for (const g of GROUPS) for (const i of g.items) for (const c of i.children ?? []) {
    assert.equal(c.view, i.view, `${c.id} opens the same panel as its parent`);
    assert.ok(c.route === i.route, `${c.id} stays inside ${i.route}`);
  }
});

test('the default order is the order a first-time user gets', () => {
  for (const g of GROUPS) {
    const ranks = g.items.map((i) => i.rank);
    assert.deepEqual([...ranks].sort((a, b) => a - b), ranks, `${g.label} is written in its default order`);
    const ordered = orderedItems(g.items, {});
    assert.deepEqual(ordered.map((d) => d.id), g.items.map((d) => d.id), `${g.label} needs no history to make sense`);
  }
  assert.deepEqual(orderedGroups({}).map((g) => g.id), GROUPS.map((g) => g.id), 'groups keep their order');
});

test('what one person opens comes first, and only inside its own group', () => {
  const now = Date.now();
  const usage = { 'work/pr': { n: 9, at: now - 1000 }, 'settings/guide': { n: 4, at: now - 500 } };
  const groups = orderedGroups(usage, now);
  const work = groups.find((g) => g.id === 'work')!;
  assert.equal(work.items[0].id, 'work/pr', 'the most used destination is first in its group');
  const start = groups.find((g) => g.id === 'start')!;
  assert.equal(start.items[0].id, 'chat', 'another group is untouched by that use');
  assert.deepEqual(groups.map((g) => g.id), GROUPS.map((g) => g.id), 'groups never swap places');
});

test('a visit stops counting after a month', () => {
  const now = Date.now();
  const stale = { 'work/pr': { n: 99, at: now - RECENT_MS - 1 } };
  const work = orderedGroups(stale, now).find((g) => g.id === 'work')!;
  assert.equal(work.items[0].id, 'work/projects', 'old use falls back to the default order');
});

test('search matches the words people type, in the one order', () => {
  assert.deepEqual(searchDestinations(''), [], 'an empty query shows no results');
  assert.equal(searchDestinations('files')[0].id, 'library/files');
  assert.equal(searchDestinations('mail')[0].id, 'settings/google', 'mail finds Google without saying Google');
  assert.equal(searchDestinations('api key')[0].id, 'settings/providers/keys', 'a child is findable on its own');
  assert.equal(searchDestinations('remember')[0].id, 'library/memory');
  assert.deepEqual(searchDestinations('zzzz'), []);
  const now = Date.now();
  const usage = { 'work/pr': { n: 5, at: now - 10 } };
  const hits = searchDestinations('p', usage, now).map((d) => d.id);
  assert.ok(hits.includes('work/pr'), 'search keeps the same personal order as the drawer');
});

test('the sky uses the same order as the list, and loses nothing', () => {
  for (const planet of Object.keys(PLANET_MOONS)) {
    assert.deepEqual(moonsFor(planet, PLANET_MOONS[planet], {}), PLANET_MOONS[planet], `${planet} keeps its default moons`);
  }
  const now = Date.now();
  const usage = { 'settings/usage': { n: 3, at: now - 10 } };
  const providers = moonsOf('providers', usage);
  assert.equal(providers.shown[0], 'Usage', 'a moon they actually opened moves to the front');
  assert.equal(new Set(providers.shown).size, providers.shown.length, 'no moon is drawn twice');
});

test('no label assumes a particular person or an insider abbreviation', () => {
  for (const d of ALL_DESTS) {
    assert.ok(d.label.length <= 28, `${d.id} label is short enough to read`);
    assert.ok(!/^[A-Z0-9 &]+$/.test(d.label), `${d.id} is not shouted in capitals`);
    assert.ok(!/\b(PR|MCP|CRM|API|LLM|RAG)\b/.test(d.label), `${d.id} spells it out for a newcomer`);
    assert.ok(d.hint.length > 10, `${d.id} says what it is for`);
    assert.ok(findDest(d.id), `${d.id} is findable by its own id`);
  }
});

test('a panel taller than its window scrolls inside itself; nothing is clipped away', () => {
  const css = read('../src/styles/hud.css');
  const body = css.slice(css.indexOf('.dest-win-body {'), css.indexOf('}', css.indexOf('.dest-win-body {')));
  assert.match(body, /overflow-y:\s*auto/, 'the window body scrolls');
  assert.match(body, /min-height:\s*0/, 'a flex child without min-height:0 grows past the window and gets clipped');
  const win = css.slice(css.indexOf('.dest-win {'), css.indexOf('}', css.indexOf('.dest-win {')));
  assert.match(win, /overflow:\s*hidden/, 'the window frames its content');
  assert.doesNotMatch(body, /overflow:\s*hidden/, 'the scrolling body is never the thing that hides content');
  assert.doesNotMatch(body, /height:\s*\d{3}px/, 'no fixed height on the body');
});
