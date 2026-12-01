import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER, planCrew, crewSummary, seedRoster } from '../src/lib/roster.ts';
import { clampMaxActive } from '../api/_lib/runner.ts';

test('the roster holds the agreed specialists, honest about today', () => {
  assert.ok(ROSTER.length >= 17, '11 approved + 6 extra specialists');
  for (const a of ROSTER) {
    assert.ok(a.name && a.role && a.canToday, `${a.id} needs a name, role and honest capability`);
  }
  const img = ROSTER.find((a) => a.id === 'image-creator');
  assert.ok(img?.notYet?.includes('No image provider'), 'image agent must not pretend it can generate');
  const vid = ROSTER.find((a) => a.id === 'video-producer');
  assert.ok(vid?.notYet?.includes('No video or audio provider'), 'video agent must not pretend it can generate');
  const ads = ROSTER.find((a) => a.id === 'paid-ads');
  assert.ok(ads?.notYet?.includes('no spend'), 'ads agent states no spend is possible');
});

test('a simple question gets one agent, not eleven', () => {
  assert.equal(planCrew('what time is it').length, 0);
  assert.equal(crewSummary('what time is it'), 'one agent is enough for this');
});

test('a big build pulls a crew with orchestrator and QA', () => {
  const crew = planCrew('build a SaaS app with login, database schema, code the react frontend, design the brand and write the landing page copy');
  const ids = crew.map((a) => a.id);
  assert.ok(ids.includes('orchestrator'), 'orchestrator leads a multi-specialist job');
  assert.ok(ids.includes('saas-engineer') || ids.includes('developer'));
  assert.ok(ids.includes('qa-security'), 'QA reviews anything being built');
  assert.ok(ids.includes('graphic-designer'));
  assert.ok(ids.includes('copywriter'));
});

test('seeding creates drafts once, idempotent by name', () => {
  const made: Array<{ kind: string; name: string; status?: string }> = [];
  const draft = (x: { kind: 'agent'; name: string }) => { made.push(x); };
  const n1 = seedRoster(draft, () => made.map((m) => m.name));
  assert.equal(n1, ROSTER.length);
  const n2 = seedRoster(draft, () => made.map((m) => m.name));
  assert.equal(n2, 0, 'second seed adds nothing');
});

test('the concurrency cap is a clamped user setting: 1-11, default 2', () => {
  assert.equal(clampMaxActive(undefined), 2);
  assert.equal(clampMaxActive('abc'), 2);
  assert.equal(clampMaxActive(0), 1);
  assert.equal(clampMaxActive(5), 5);
  assert.equal(clampMaxActive(99), 11);
});
