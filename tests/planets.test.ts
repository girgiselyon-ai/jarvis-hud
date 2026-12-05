import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORDERS, orbitSlot, planetsOf } from '../src/lib/planets.ts';
import { moonChildren } from '../src/lib/planetMoons.ts';

test('always eight planets, in the fixed order, each with a name and a place to open', () => {
  const ps = planetsOf();
  assert.equal(ps.length, 8);
  assert.deepEqual(ps.map((p) => p.id), [...ORDERS]);
  for (const p of ps) {
    assert.ok(p.name.length > 2, `${p.id} has a name`);
    assert.ok(p.place.includes('/'), `${p.id} opens somewhere`);
    assert.equal(p.count, 0, `${p.id} reads zero when nothing is there`);
    assert.equal(p.tone, p.id === 'governance' ? 'live' : 'off');
  }
});

test('real counts come through, and waiting turns a planet amber', () => {
  const ps = planetsOf({
    providers: [{ state: 'ready', label: 'Groq' }, { state: 'no_credential' }, { state: 'ready', label: 'Gemini' }],
    agents: [{ status: 'approved' }, { status: 'draft' }],
    skills: [{ status: 'approved' }],
    servers: [{ mode: 'live' }, { mode: 'off' }],
    projects: [{ planDraft: { steps: [1] } }, {}],
    driveConnected: true,
    driveFiles: [{}, {}, {}],
    devices: [{ lastSeen: '2026-12-04T20:00:00Z' }],
    memory: { entries: [{ category: 'personal' }, { category: 'general' }] },
    waiting: { drive: 2, device: 1, project: 0, memory: 1, pr: 1 },
  });
  const by = Object.fromEntries(ps.map((p) => [p.id, p]));
  assert.equal(by.providers.count, 2);
  assert.equal(by.providers.rows[0][1], '2 of 3');
  assert.equal(by.agents.count, 2);
  assert.equal(by.tools.count, 3, 'skills plus mcp servers');
  assert.equal(by.projects.count, 2);
  assert.equal(by.files.count, 3);
  assert.equal(by.files.tone, 'wait', 'a Drive write waiting turns FILES amber');
  assert.equal(by.devices.count, 1);
  assert.equal(by.memory.count, 2);
  assert.equal(by.governance.count, 5);
  assert.equal(by.governance.tone, 'wait');
  assert.equal(by.governance.rows[0][1], '2');
});

test('a planet with nothing in it says so instead of showing a fake number', () => {
  const by = Object.fromEntries(planetsOf({ driveConnected: false }).map((p) => [p.id, p]));
  assert.equal(by.files.unit, 'not connected');
  assert.equal(by.providers.rows[2][1], 'none yet, enter a key');
  assert.equal(by.governance.tone, 'live', 'nothing waiting is the healthy state, not a warning');
});

test('the eight slots sit on one ring, first at the top, evenly spaced', () => {
  const slots = Array.from({ length: 8 }, (_, i) => orbitSlot(i));
  const radii = slots.map((s) => Math.hypot(s.x - 50, s.y - 50));
  for (const r of radii) assert.ok(Math.abs(r - radii[0]) < 0.001, 'all eight share one ring');
  assert.ok(radii[0] >= 25 && radii[0] <= 36, `the ring stays inside the stage with room for the body and its label (radius ${radii[0]})`);
  assert.equal(Math.round(slots[0].angle), -90, 'the first slot is at the top');
  assert.ok(Math.abs(slots[0].x - 50) < 0.01 && slots[0].y < 50);
  const steps = slots.map((s, i) => (((slots[(i + 1) % 8].angle - s.angle) % 360) + 360) % 360);
  for (const step of steps) assert.ok(Math.abs(step - 45) < 0.001, `evenly spaced (got ${step})`);
  const turned = orbitSlot(0, 8, 0.25);
  assert.ok(turned.y > slots[0].y, 'a phase turns the whole ring, so the planets move on one clock');
});

test('the planets layer is rendered in both cosmos layouts, not just one', () => {
  const src = readFileSync(new URL('../src/components/CosmosChart.tsx', import.meta.url), 'utf8');
  assert.equal((src.match(/\{planetsEl\}/g) ?? []).length, 2, 'one in the full-screen layout, one in the panel layout');
  assert.ok(src.includes('const planetsEl = planetView ?'), 'built once, used by both');
});

test('the planets read their own live data, in every layout, not only inside the big-layout block', () => {
  const src = readFileSync(new URL('../src/components/CosmosChart.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes('if (!planetView) return;'), 'there is a planets loader keyed on the view');
  assert.ok(src.includes('}, [planetView]);'), 'it re-runs when the planets view is switched on');
  assert.ok(
    (src.match(/setPlanets\(planetsFromGraph\(buildCosmos\(\{/g) ?? []).length >= 2,
    'the loader sets the planets from the one graph, on its own, not only from inside the big-layout block',
  );
});

test('the old neural web is the base: the full cosmos builds the dense layout and nothing paints over it', () => {
  const cosmos = readFileSync(new URL('../src/components/CosmosChart.tsx', import.meta.url), 'utf8');
  assert.ok(cosmos.includes('bigRef.current = big || full'), 'the full-screen view gets every shell, the jobs and the system nodes');
  assert.equal((cosmos.match(/cosmos-space cosmos-space-base/g) ?? []).length, 2, 'the star field sits behind the canvas in both layouts');
  assert.equal((cosmos.match(/\{!planetView && <div className="cosmos-core-overlay"/g) ?? []).length, 2, 'one core, never two');
  const css = readFileSync(new URL('../src/styles/hud.css', import.meta.url), 'utf8');
  const start = css.indexOf('.planet-layer {');
  const layer = css.slice(start, css.indexOf('}', start));
  assert.ok(layer.includes('rgba(4,8,16,0)'), 'the planets layer is see-through in the middle, so the web behind it is readable');
  assert.ok(!/background:\s*#[0-9a-f]{3,6}/i.test(layer), 'no solid fill hides the web');
});

test('a moon carries its own real sections as the third level', () => {
  const withKids = moonChildren('providers', 'Health');
  assert.ok(withKids.length > 0, 'a moon that holds places shows them');
  assert.deepEqual(moonChildren('providers', 'not a moon'), [], 'nothing is invented for a moon that holds nothing');
});
