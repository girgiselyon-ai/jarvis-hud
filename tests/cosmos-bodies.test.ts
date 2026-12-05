import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planetForStep } from '../src/lib/trace.ts';
import { flashUntil, noteApprovalCount } from '../src/lib/approvalFlash.ts';
import { MOON_LIMIT, PLANET_MOONS, moonsOf } from '../src/lib/planetMoons.ts';
import { ORDERS } from '../src/lib/planets.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../src/styles/hud.css');
const orbit = read('../src/components/PlanetOrbit.tsx');
const core = read('../src/components/JarvisCore.tsx');
const gate = read('../src/components/LockGate.tsx');

test('every planet has real moons, and the orbit never shows more than the limit', () => {
  for (const id of ORDERS) assert.ok((PLANET_MOONS[id] ?? []).length >= 2, `${id} has moons`);
  const exact = moonsOf('projects');
  assert.equal(exact.more.length, 0);
  const over = moonsOf('providers');
  assert.equal(over.shown.length, MOON_LIMIT);
  assert.equal(over.more.length, 1);
  assert.deepEqual([...over.shown, ...over.more], PLANET_MOONS.providers, 'nothing is dropped behind MORE');
});

test('a real step pulses the planet it touched, and an unknown step pulses nothing', () => {
  assert.equal(planetForStep('Tool: web_search'), 'tools');
  assert.equal(planetForStep('Memory recalled'), 'memory');
  assert.equal(planetForStep('Route: STANDARD'), 'providers');
  assert.equal(planetForStep('Local brain'), 'providers');
  assert.equal(planetForStep('Fallback'), 'providers');
  assert.equal(planetForStep('Error'), 'governance');
  assert.equal(planetForStep('Request received'), null);
  assert.equal(planetForStep('Reply composed'), null);
  assert.equal(planetForStep(''), null);
});

test('an approval flashes for three seconds, a second one extends it, and a drop never flashes', async () => {
  noteApprovalCount(0);
  assert.equal(flashUntil(), 0, 'the first reading only records the count');
  noteApprovalCount(2);
  const first = flashUntil() - Date.now();
  assert.ok(first > 2500 && first <= 3000, `one flash is three seconds (${first}ms)`);
  await new Promise((r) => setTimeout(r, 40));
  noteApprovalCount(3);
  const second = flashUntil() - Date.now();
  assert.ok(second > first - 60, `a new approval extends the flash instead of stacking (${second}ms)`);
  noteApprovalCount(1);
  assert.ok(flashUntil() - Date.now() <= second, 'a count going down never flashes');
});

test('the field holds bodies, not cards and dots', () => {
  for (const gone of ['.planet-dot', '.planet-wait', '.moon-dot']) {
    assert.ok(!css.includes(`${gone} {`), `${gone} is gone from the stylesheet`);
  }
  assert.ok(css.includes('.planet-body {'), 'planets are drawn as bodies');
  assert.ok(css.includes('.moon-orb {'), 'moons are drawn as bodies');
  assert.ok(css.includes('.moon-host-orb {'), 'the parent keeps its own body');
  const planetRule = css.slice(css.indexOf('.planet {'), css.indexOf('.planet-body-wrap'));
  assert.ok(/border: 0/.test(planetRule), 'the planet has no frame');
  assert.ok(/background: none/.test(planetRule), 'the planet has no card fill');
  assert.ok(!/planet-host-count/.test(css), 'the parent card caption is gone');
});

test('the approval flash is one calm overlay that respects reduced motion', () => {
  assert.ok(css.includes('.cosmos-flash {'), 'the flash overlay exists');
  assert.ok(css.includes('[data-motion="reduced"] .cosmos-flash'), 'reduced motion gets a flat tint');
  assert.ok(!css.includes('prefers-reduced-motion'), 'motion comes from one place: the in-app control, never the media query');
  assert.ok(orbit.includes('useApprovalFlash()'), 'the cosmos watches for a new approval');
});

test('one core, shared by the login screen and the cosmos', () => {
  assert.ok(core.includes('length: 7'), 'seven orbits, as the login page had');
  assert.ok(core.includes('runtime.analyser'), 'speaking follows the real output audio level');
  assert.ok(core.includes('useMotionMode'), 'the core follows the in-app motion control');
  assert.ok(core.includes("motion === 'off'"), 'off is a still, lit star');
  assert.ok(core.includes('[state, motion]'), 'flipping the control restarts the loop instead of leaving it running');
  assert.ok(gate.includes('<JarvisCore'), 'the login screen uses the shared core');
  assert.ok(!gate.includes('function Reactor'), 'the old private reactor is gone');
  assert.ok(orbit.includes('<JarvisCore'), 'the cosmos centre is the same star');
  assert.ok(css.includes('@keyframes jc-spin'), 'the orbits turn');
});

test('the trace layer draws only real steps', () => {
  assert.ok(orbit.includes('planetForStep(step.label)'), 'a pulse is aimed by the step label');
  assert.ok(orbit.includes('activity.steps'), 'the pulses come from the real activity trace');
  assert.ok(css.includes('.planet-pulse {'), 'the pulse has a body');
  assert.ok(!/setInterval\([^)]*pulse/i.test(orbit), 'nothing pulses on a timer');
});
