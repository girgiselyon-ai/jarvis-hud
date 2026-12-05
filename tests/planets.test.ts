import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORDERS, orbitSlot, planetsOf } from '../src/lib/planets.ts';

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
  const a = orbitSlot(0), b = orbitSlot(4), c = orbitSlot(7);
  assert.ok(Math.abs(a.x - 50) < 0.01 && a.y < 15);
  assert.ok(Math.abs(b.x - 50) < 0.01 && b.y > 85);
  assert.ok(c.x < 50 && c.y < 50);
  assert.equal(Math.round(a.angle), -90);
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
    (src.match(/setPlanets\(planetsOf\(\{/g) ?? []).length >= 2,
    'the loader sets the planets on its own, not only from inside the big-layout block',
  );
});
