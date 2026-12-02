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

import { dueState, dueSteps, projectActivity, updateProject } from '../src/lib/projects.ts';
test('dueState by calendar day', () => {
  const now = new Date(2026, 11, 1, 23, 30);
  assert.equal(dueState('2026-11-30', now), 'overdue');
  assert.equal(dueState('2026-12-01', now), 'today');
  assert.equal(dueState('2026-12-03', now), 'soon');
  assert.equal(dueState('2026-12-04', now), 'later');
  assert.equal(dueState('soon-ish', now), 'none');
  assert.equal(dueState(undefined, now), 'none');
});
test('dueSteps lists open steps of active projects only, most urgent first', () => {
  const a = createProject('DueA');
  updateProject(a.id, { plan: [{ id: 's1', title: 'late', status: 'todo', due: '2000-01-01' }, { id: 's2', title: 'finished', status: 'done', due: '2000-01-01' }, { id: 's3', title: 'far', status: 'todo', due: '2999-01-01' }] });
  const b = createProject('DueB');
  updateProject(b.id, { status: 'paused', plan: [{ id: 's4', title: 'paused one', status: 'todo', due: '2000-01-01' }] });
  const d = dueSteps().filter((x) => x.projectId === a.id || x.projectId === b.id);
  assert.deepEqual(d.map((x) => x.step.title), ['late']);
  assert.equal(d[0].state, 'overdue');
});
test('projectActivity merges chats and audit entries that name the project', () => {
  const p = createProject('ActP');
  newConversation(p.id).messages.push({ role: 'user', text: 'hi', at: new Date().toISOString() });
  updateProject(p.id, { statusNote: 'moving' });
  const items = projectActivity(findProject(p.id)!);
  assert.ok(items.some((x) => x.kind === 'chat'));
  assert.ok(items.some((x) => x.kind === 'change' && /project.update/.test(x.text)));
});

import { addDecision, approveDecision, proposeDecision, rejectDecision } from '../src/lib/projects.ts';
import { PROJECT_TEMPLATES } from '../src/lib/projectTemplates.ts';
test('a decision JARVIS proposes is a draft until approved; the user can also record directly', () => {
  const p = createProject('Dec');
  switchProject(p.id, true);
  newConversation(p.id);
  proposeDecision('Use free hosting', 'no budget', p.id);
  let f = findProject(p.id)!;
  assert.equal(f.decisions ?? undefined, undefined);
  assert.equal(f.decisionDrafts!.length, 1);
  assert.ok(approveDecision(p.id, f.decisionDrafts![0].id));
  f = findProject(p.id)!;
  assert.equal(f.decisions![0].text, 'Use free hosting');
  assert.equal(f.decisionDrafts!.length, 0);
  assert.equal(projectContext()?.decisions?.[0].why, 'no budget');
  proposeDecision('Skip ads', undefined, p.id);
  rejectDecision(p.id, findProject(p.id)!.decisionDrafts![0].id);
  assert.equal(findProject(p.id)!.decisionDrafts!.length, 0);
  assert.equal(findProject(p.id)!.decisions!.length, 1);
  assert.ok(addDecision(p.id, 'Launch Friday', 'event date'));
  assert.equal(addDecision(p.id, '   '), false);
});
test('templates give a plan draft, never an active plan', () => {
  const t = PROJECT_TEMPLATES.find((x) => x.id === 'website')!;
  const p = createProject('Tpl', '', { planDraft: { steps: t.steps.map((s) => ({ id: '', title: s, status: 'todo' as const })), at: new Date().toISOString() } });
  const f = findProject(p.id)!;
  assert.equal((f.plan ?? []).length, 0);
  assert.equal(f.planDraft!.steps.length, t.steps.length);
  assert.ok(new Set(f.planDraft!.steps.map((s) => s.id)).size === t.steps.length);
});
test('notes are stored and passed to JARVIS as data', () => {
  const p = createProject('Nt');
  switchProject(p.id, true);
  newConversation(p.id);
  updateProject(p.id, { notes: 'call the printer' });
  assert.equal(projectContext()?.notes, 'call the printer');
});

import { archiveSuggestions, idleDays, projectMarkdown, weeklyReview, exportFileName } from '../src/lib/projectReview.ts';
test('idle projects are suggested for archive, never archived by themselves', () => {
  const p = createProject('Idle one');
  const later = new Date(Date.now() + 40 * 86400000);
  assert.ok(idleDays(findProject(p.id)!, later) >= 39);
  assert.ok(archiveSuggestions(later).some((x) => x.project.id === p.id));
  assert.ok(!archiveSuggestions(new Date()).some((x) => x.project.id === p.id));
  assert.equal(findProject(p.id)!.status, 'active');
  updateProject(p.id, { plan: [{ id: 'z', title: 'in flight', status: 'doing' }] });
  assert.ok(!archiveSuggestions(new Date(Date.now() + 90 * 86400000)).some((x) => x.project.id === p.id));
});
test('weekly review flags a plan with nothing in progress', () => {
  const p = createProject('Rev');
  updateProject(p.id, { plan: [{ id: 'a', title: 'one', status: 'todo' }, { id: 'b', title: 'two', status: 'done' }] });
  const l = weeklyReview().find((x) => x.projectId === p.id)!;
  assert.equal(l.done, 1);
  assert.ok(l.flags.includes('nothing in progress'));
  assert.deepEqual(l.next, ['one']);
});
test('markdown export carries brief, plan, decisions, notes and memory', () => {
  const p = createProject('Export Me', '', { brief: { goal: 'G' }, notes: 'N1' });
  updateProject(p.id, { plan: [{ id: 'a', title: 'step', status: 'done', due: '2026-12-01' }] });
  addDecision(p.id, 'Dec one', 'why');
  const md = projectMarkdown(findProject(p.id)!);
  for (const part of ['# Export Me', '- goal: G', '- [x] step (due 2026-12-01)', 'Dec one (because why)', 'N1']) assert.ok(md.includes(part), part);
  assert.equal(exportFileName(findProject(p.id)!), 'export-me.md');
});

test('approvals report a visible result, and failures are marked failed', async () => {
  const toast = await import('../src/lib/toast');
  const proj = await import('../src/lib/projects');
  toast.clearResultsForTest();
  const p = proj.createProject('Result test');
  const q = proj.proposeFact('Uses free hosting', p.id);
  assert.ok(q);
  assert.ok(proj.approveProposal(q!.id));
  const r = toast.listResults();
  assert.equal(r.length, 1);
  assert.equal(r[0].ok, true);
  assert.match(r[0].text, /Memory recorded in Result test/);
  const q2 = proj.proposeFact('Another fact', p.id);
  proj.rejectProposal(q2!.id);
  assert.match(toast.listResults().at(-1)!.text, /rejected.*Nothing was recorded/);
  toast.clearResultsForTest();
});

test('project Drive folder is kept only with a valid id and a clean name', async () => {
  const proj = await import('../src/lib/projects');
  const p = proj.createProject('Files test');
  proj.updateProject(p.id, { driveFolder: { id: '1AbC_def-123', name: 'Files test' } });
  assert.equal(proj.findProject(p.id)!.driveFolder?.id, '1AbC_def-123');
  proj.updateProject(p.id, { driveFolder: { id: "bad id'; drop", name: 'x' } });
  assert.equal(proj.findProject(p.id)!.driveFolder?.id, '1AbC_def-123');
});

test('learned project facts skip duplicates; MOVE takes a proposal out and can restore it', async () => {
  const proj = await import('../src/lib/projects');
  const p = proj.createProject('Route test');
  const a = proj.proposeLearned('Site must be plain PHP only', p.id);
  assert.ok(a);
  assert.equal(proj.proposeLearned('site must be plain php only!', p.id), null);
  const taken = proj.takeProposal(a!.id);
  assert.ok(taken);
  assert.equal(proj.listProposals().some((x) => x.id === a!.id), false);
  proj.restoreProposal(taken!);
  assert.equal(proj.listProposals().some((x) => x.id === a!.id), true);
  proj.rejectProposal(a!.id);
});

test('the inbox store publishes server approvals for the home box', async () => {
  const { publishInbox, INBOX_LABEL } = await import('../src/lib/inboxStore');
  publishInbox([{ id: 'dra-1', type: 'drive', title: 'Drive: trash x', detail: '', at: '', where: 'library/files' }]);
  assert.equal(INBOX_LABEL.drive, 'DRIVE');
  publishInbox([]);
});
