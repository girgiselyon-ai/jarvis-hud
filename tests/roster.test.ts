import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROSTER, planCrew, crewSummary, rosterCatalog, planAdoption, RETIRED_AGENTS, isRetiredAgent } from '../src/lib/roster.ts';
import { defaultSkills } from '../src/lib/default-skills.ts';
import { clampMaxActive } from '../api/_lib/runner.ts';

test('the default roster holds the vision-doc specialist set, honest about today', () => {
  // 12 vision-doc specialists + the 4 business agents Elyon approved 2026-12-03 = 16.
  assert.equal(ROSTER.length, 16, 'the default roster is the vision-doc set plus the four business agents Elyon approved 2026-12-03');
  for (const a of ROSTER) {
    assert.ok(a.name && a.role && a.canToday, `${a.id} needs a name, role and honest capability`);
  }
  const designer = ROSTER.find((a) => a.id === 'graphic-designer');
  assert.ok(designer?.canToday.includes('approval card'), 'designer points to the approval-gated image chain');
  assert.ok(designer?.notYet?.includes('approval'), 'designer stays honest: runs produce SVG, image generation waits for approval in chat');
  const assistant = ROSTER.find((a) => a.id === 'assistant-scheduler');
  assert.ok(assistant?.notYet?.includes('approval'), 'assistant stays approval-gated for any real action');
  assert.ok(assistant?.canToday.includes('Google Calendar') && assistant?.canToday.includes('2026-12-03'), 'assistant owns the approved calendar read+write scope');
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
  assert.ok(ids.includes('qa-tester'), 'QA reviews anything being built');
  assert.ok(!ids.includes('qa-security'), 'QA and security are separate agents now');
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

test('the doc split: QA and Security are independent agents, Memory Curator exists, all honest', () => {
  const ids = ROSTER.map((a) => a.id);
  assert.ok(ids.includes('qa-tester') && ids.includes('security-reviewer'), 'QA and Security are separate');
  assert.ok(ids.includes('memory-curator'), 'Memory Curator is on the roster');
  assert.ok(!ids.includes('qa-security'), 'the combined agent is gone from the roster');
  const sec = ROSTER.find((a) => a.id === 'security-reviewer')!;
  assert.match(sec.canToday, /Defensive only/);
  const qa = planCrew('security audit of permissions and secrets');
  assert.ok(qa.some((a) => a.id === 'security-reviewer'), 'security words pull the Security Reviewer');
  assert.ok(!qa.some((a) => a.id === 'qa-tester'), 'security words do not pull QA');
  const mem = ROSTER.find((a) => a.id === 'memory-curator')!;
  assert.ok(mem.notYet && /never deletes/i.test(mem.notYet), 'curator never edits approved memory alone');
});
test('the four business agents are on the roster with their honest limits', () => {
  const ids = ROSTER.map((a) => a.id);
  for (const id of ['business-strategist', 'marketing-specialist', 'finance-analyst', 'operations-manager']) assert.ok(ids.includes(id), `${id} missing`);
  const fin = ROSTER.find((a) => a.id === 'finance-analyst');
  assert.match(fin?.notYet ?? '', /never touches a bank/i);
  const mkt = ROSTER.find((a) => a.id === 'marketing-specialist');
  assert.match(mkt?.notYet ?? '', /publishes nothing|never spends/i);
  const biz = planCrew('write a business plan and a go to market strategy for my startup');
  assert.ok(biz.some((a) => a.id === 'business-strategist'), 'business goals reach the strategist');
});
test('the retired list is exactly the 9 orphans Elyon ordered deleted, and never overlaps the live roster', () => {
  assert.equal(RETIRED_AGENTS.length, 9);
  const ids = RETIRED_AGENTS.map((a) => a.id).sort();
  assert.deepEqual(ids, ['devops-reviewer', 'image-creator', 'marketing-researcher', 'paid-ads', 'product-ux', 'qa-security', 'seo-analyst', 'support-responder', 'video-producer']);
  for (const live of ROSTER) assert.ok(!isRetiredAgent('agent', live.name), `live roster agent ${live.id} must never match the retired list`);
  assert.ok(isRetiredAgent('agent', 'qa and security reviewer'), 'match is case-insensitive');
  assert.ok(!isRetiredAgent('skill', 'QA and Security Reviewer'), 'only agents are removed, never a same-named skill');
});
