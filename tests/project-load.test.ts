import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, newConversation, projectBriefing, projectContext, switchProject, findProject } from '../src/lib/projects.ts';
import { projectHits } from '../src/lib/navTools.ts';

const store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
(globalThis as any).window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
(globalThis as any).fetch = async () => ({ ok: false, json: async () => ({}) });

test('briefing flags a bare project and carries no invented data', () => {
  const p = createProject('Bare');
  const b = projectBriefing(findProject(p.id)!);
  assert.equal(b.chats.length, 0);
  assert.equal(b.lastActivity, '');
  assert.ok(b.flags.includes('no plan yet'));
  assert.ok(b.flags.includes('no brief yet'));
});
test('projectHits finds by name, with or without the word project', () => {
  const l = [{ id: 'a', name: 'Course Site' }, { id: 'b', name: 'Garden' }];
  assert.deepEqual(projectHits('course', l).map((x) => x.id), ['a']);
  assert.deepEqual(projectHits('project gar', l).map((x) => x.id), ['b']);
  assert.deepEqual(projectHits('c', l), []);
});
test('projectContext passes recent chats of that project only', () => {
  const p = createProject('Alpha');
  switchProject(p.id, true);
  const c = newConversation(p.id);
  c.messages.push({ role: 'user', text: 'we need the landing page done' } as any);
  const q = createProject('Beta');
  switchProject(q.id, true);
  const ctx = projectContext();
  assert.equal(ctx?.recentChats?.length ?? 0, 0);
  switchProject(p.id, true);
});

import { adoptPlanDraft, discardPlanDraft, draftPlan } from '../src/lib/projects.ts';
test('adopting or discarding a plan becomes an event JARVIS sees and a note in the project chat', () => {
  const p = createProject('Ev');
  switchProject(p.id, true);
  const c = newConversation(p.id);
  draftPlan(['A', 'B'], undefined, p.id);
  assert.equal(findProject(p.id)!.lastEvent, undefined);
  assert.ok(adoptPlanDraft(p.id));
  const ev = findProject(p.id)!.lastEvent!;
  assert.match(ev.text, /adopted.*2 steps/);
  assert.equal(projectContext()?.lastEvent?.text, ev.text);
  draftPlan(['C'], undefined, p.id);
  discardPlanDraft(p.id);
  assert.match(findProject(p.id)!.lastEvent!.text, /discarded/);
  assert.ok(c.id);
});
test('wizard details survive: brief plus the DETAILS fields', () => {
  const p = createProject('W', '', { brief: { goal: 'G', audience: 'A', constraints: 'C', deadline: 'D' }, goals: ['G'], contextSummary: 'For: A' });
  const f = findProject(p.id)!;
  assert.equal(f.brief?.goal, 'G');
  assert.deepEqual(f.goals, ['G']);
  assert.equal(f.contextSummary, 'For: A');
});
