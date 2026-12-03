import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER, planCrew, crewSummary, rosterCatalog, planAdoption, defaultSkills } from '../src/lib/roster.ts';
import { clampMaxActive } from '../api/_lib/runner.ts';

test('the default roster holds the agreed 10 specialists, honest about today', () => {
  assert.equal(ROSTER.length, 10, 'the default roster is exactly the approved 10 agents');
  for (const a of ROSTER) {
    assert.ok(a.name && a.role && a.canToday, `${a.id} needs a name, role and honest capability`);
  }
  const designer = ROSTER.find((a) => a.id === 'graphic-designer');
  assert.ok(designer?.canToday.includes('approval card'), 'designer points to the approval-gated image chain');
  assert.ok(designer?.notYet?.includes('approval'), 'designer stays honest: runs produce SVG, image generation waits for approval in chat');
  const assistant = ROSTER.find((a) => a.id === 'assistant-scheduler');
  assert.ok(assistant?.notYet?.includes('approval'), 'assistant stays approval-gated for any real action');
  const researcher = ROSTER.find((a) => a.id === 'research-analyst');
  assert.ok(researcher, 'one merged research role covers market and SEO');
  assert.ok(researcher?.triggers.includes('market') && researcher?.triggers.includes('seo'), 'merged triggers keep market and seo');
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

test('the roster is offered as a base library, adopted by name, idempotent', () => {
  const entries = rosterCatalog();
  assert.equal(entries.length, ROSTER.length);
  assert.ok(entries.every((e) => e.catalogId.startsWith('roster-') && e.kind === 'agent' && e.needs === 'runner'));
  assert.ok(entries.every((e) => e.description.includes('CAN TODAY')), 'honest capability text survives');
  // fresh browser: everything is added
  const fresh = planAdoption([], entries);
  assert.equal(fresh.add.length, ROSTER.length);
  assert.equal(fresh.adopt.length, 0);
  // an instance that already has the agents by name: they are adopted (upgraded), not duplicated
  const seeded = ROSTER.map((a) => ({ kind: 'agent', name: a.name, catalogId: null }));
  const again = planAdoption(seeded, entries);
  assert.equal(again.adopt.length, ROSTER.length);
  assert.equal(again.add.length, 0, 'no duplicate by name');
  // already imported (catalogId present): nothing happens
  const done = entries.map((e) => ({ kind: 'agent', name: e.name, catalogId: e.catalogId }));
  const third = planAdoption(done, entries);
  assert.equal(third.adopt.length + third.add.length, 0, 'second import is a no-op');
});

test('the default skills are exactly the flagged catalog entries: 20 skills, no plugins or agents', () => {
  const skills = defaultSkills();
  assert.equal(skills.length, 20);
  assert.ok(skills.every((e) => e.kind === 'skill'), 'defaults are skills only');
  const ids = skills.map((e) => e.catalogId);
  assert.equal(new Set(ids).size, 20, 'default catalogIds are unique');
  assert.ok(ids.includes('superpowers/verification-before-completion'), 'the honesty skill ships by default');
  assert.ok(ids.includes('anthropic/skill-creator'), 'any user can grow their own skills');
});

test('the concurrency cap is a clamped user setting: 1-11, default 2', () => {
  assert.equal(clampMaxActive(undefined), 2);
  assert.equal(clampMaxActive('abc'), 2);
  assert.equal(clampMaxActive(0), 1);
  assert.equal(clampMaxActive(5), 5);
  assert.equal(clampMaxActive(99), 11);
});
