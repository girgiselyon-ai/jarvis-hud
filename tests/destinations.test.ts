import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_DESTS, MAX_DEPTH, TABS, VIEWS, findDest, flatRows, KNOWN_SECTIONS, moonsFor, orderedNodes, orderedTabs, parentsOf, pathOf, searchDestinations, trailOf, walkNodes, RECENT_MS } from '../src/lib/destinations.ts';
import { DESTS } from '../src/lib/nav.ts';
import { PLANET_MOONS, moonsOf } from '../src/lib/planetMoons.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const view = read('../src/components/SectionView.tsx');
const drawer = read('../src/components/DestinationDrawer.tsx');

test('level one is the old header, in its old order, and HOME is the cosmos', () => {
  assert.deepEqual(TABS.map((t) => t.label), ['WORK', 'CHAT', 'LIBRARY', 'SETTINGS']);
  assert.ok(!TABS.some((t) => t.label === 'HOME'), 'HOME is not a tab: it is the cosmos itself');
});

test('level two is exactly the old sub-tabs: same names, same order, same count', () => {
  for (const tab of TABS) {
    const old = DESTS.find((d) => d.id === tab.id);
    assert.ok(old, `${tab.label} was a header tab`);
    if (tab.id === 'chat') continue;
    assert.deepEqual(tab.items.map((i) => i.label), old!.sections.map((s) => s.label), `${tab.label} keeps the old sub-tabs in the old order`);
  }
  const oldCount = DESTS.filter((d) => d.id !== 'home').reduce((n, d) => n + (d.id === 'chat' ? 1 : d.sections.length), 0);
  assert.equal(TABS.reduce((n, t) => n + t.items.length, 0), oldCount, 'the counts match the old header exactly');
});

test('one id, one home: nothing appears twice at any depth', () => {
  const seen = new Map<string, number>();
  for (const { node } of walkNodes(TABS.flatMap((t) => t.items))) seen.set(node.id, (seen.get(node.id) ?? 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1);
  assert.deepEqual(dupes, [], 'no id appears twice');
  assert.equal(new Set(ALL_DESTS.map((d) => d.id)).size, ALL_DESTS.length, 'the flat list has no duplicates');
});

test('a child belongs to exactly one parent, and never to another tab', () => {
  for (const { node, parents } of walkNodes(TABS.flatMap((t) => t.items))) {
    if (!parents.length) continue;
    const parent = parents[parents.length - 1];
    assert.ok(node.id.startsWith(`${parent.id}/`), `${node.id} is named under its parent ${parent.id}`);
    assert.equal(parentsOf(node.id).map((p) => p.id).join('/'), parents.map((p) => p.id).join('/'), `${node.id} has one parent chain`);
    const tab = TABS.find((t) => walkNodes(t.items).some((x) => x.node.id === node.id));
    assert.equal(tab, TABS.find((t) => walkNodes(t.items).some((x) => x.node.id === parents[0].id)), `${node.id} stays inside one tab`);
  }
  const pr = ALL_DESTS.filter((d) => d.view === 'pr');
  assert.equal(pr.length, 1, 'pull requests has exactly one home');
});

test('the tree goes deeper than three, and six levels are supported', () => {
  assert.equal(MAX_DEPTH, 6);
  const deepest = Math.max(...walkNodes(TABS.flatMap((t) => t.items)).map((x) => x.depth));
  assert.ok(deepest >= 4, `the tree already has real depth (${deepest})`);
  // The drawer walks children one level at a time instead of a hard-coded two-level list.
  assert.match(drawer, /scopeNode\.children/, 'the drawer renders whatever sits inside the current level');
  assert.match(drawer, /setScope\(/, 'and you can go deeper');
  assert.doesNotMatch(drawer, /children\?\.length\) \{\s*<div className="dest-children">\{item\.children/, 'no fixed two-level renderer');
});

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

test('the default order is the old order, and only siblings adapt', () => {
  for (const tab of TABS) {
    assert.deepEqual(orderedNodes(tab.items, {}).map((d) => d.id), tab.items.map((d) => d.id), `${tab.label} needs no history to make sense`);
  }
  const now = Date.now();
  const usage = { 'work/pr': { n: 9, at: now - 1000 } };
  const work = orderedTabs(usage, now).find((t) => t.id === 'work')!;
  assert.equal(work.items[0].id, 'work/pr', 'the most used destination is first in its tab');
  assert.deepEqual(orderedTabs(usage, now).map((t) => t.id), TABS.map((t) => t.id), 'tabs never swap places');
  const stale = { 'work/pr': { n: 99, at: now - RECENT_MS - 1 } };
  assert.equal(orderedTabs(stale, now).find((t) => t.id === 'work')!.items[0].id, 'work/projects', 'old use falls back to the default order');
});

test('search reaches any depth, and is scoped to where you are', () => {
  assert.deepEqual(searchDestinations(''), []);
  const deep = searchDestinations('done');
  assert.ok(deep.some((h) => h.depth >= 4), 'a level-four item is findable in the global search');
  assert.ok(deep.every((h) => h.path.length > 0), 'every hit says where it lives');
  assert.equal(searchDestinations('mail')[0].node.id, 'settings/google', 'mail finds Google without saying Google');
  assert.equal(searchDestinations('api key')[0].node.id, 'settings/providers/keys', 'a child is findable on its own');
  assert.equal(pathOf('settings/providers/keys'), 'PROVIDERS / KEYS & LIMITS', 'the breadcrumb names the trail');
  assert.deepEqual(trailOf('nope'), []);
  const inside = searchDestinations('keys').filter((h) => h.node.id.startsWith('settings/providers/'));
  assert.ok(inside.length >= 1, 'a scoped search can narrow to one subtree');
});

test('the flat rows are the drawer order, each with its breadcrumb', () => {
  const rows = flatRows({});
  assert.equal(rows.length, ALL_DESTS.length, 'every node appears once');
  assert.equal(rows[0].depth, 2, 'the tab is level one, so its first item is level two');
  assert.ok(rows.every((r) => r.path.startsWith('WORK') || r.path.startsWith('CHAT') || r.path.startsWith('LIBRARY') || r.path.startsWith('SETTINGS')));
});

test('the sky uses the same order as the list, and loses nothing', () => {
  for (const planet of Object.keys(PLANET_MOONS)) {
    assert.deepEqual(moonsFor(planet, PLANET_MOONS[planet], {}), PLANET_MOONS[planet], `${planet} keeps its default moons`);
  }
  const now = Date.now();
  const providers = moonsOf('providers', { 'settings/usage': { n: 3, at: now - 10 } });
  assert.equal(providers.shown[0], 'Usage', 'a moon they actually opened moves to the front');
  assert.equal(new Set(providers.shown).size, providers.shown.length, 'no moon is drawn twice');
});

test('a panel taller than its window scrolls inside itself; nothing is clipped away', () => {
  const css = read('../src/styles/hud.css');
  const body = css.slice(css.indexOf('.scroll-body, .dest-win-body'), css.indexOf('}', css.indexOf('.scroll-body, .dest-win-body')));
  assert.match(body, /overflow-y:\s*auto/, 'the window body scrolls');
  assert.match(body, /min-height:\s*0/, 'a flex child without min-height:0 grows past the window and gets clipped');
  const win = css.slice(css.indexOf('.dest-win {'), css.indexOf('}', css.indexOf('.dest-win {')));
  assert.match(win, /overflow:\s*hidden/, 'the window frames its content');
  assert.doesNotMatch(body, /overflow:\s*hidden/, 'the scrolling body is never the thing that hides content');
  assert.doesNotMatch(body, /height:\s*\d{3}px/, 'no fixed height on the body');
});

test('level-two names are the ones he knows, and every place says what it is for', () => {
  for (const d of ALL_DESTS) {
    assert.ok(d.label.length <= 30, `${d.id} label is short enough to read`);
    assert.ok(d.hint.length > 10, `${d.id} says what it is for`);
    assert.ok(findDest(d.id), `${d.id} is findable by its own id`);
  }
});
