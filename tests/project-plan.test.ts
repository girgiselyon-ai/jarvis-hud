import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptPlanDraft, createProject, discardPlanDraft, draftPlan, findProject, newConversation, projectContext, projectOverview, switchProject, updateProject } from '../src/lib/projects.ts';

const store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
(globalThis as any).window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
(globalThis as any).fetch = async () => ({ ok: false, json: async () => ({}) });

test('the wizard stores a brief; partial updates merge instead of wiping it', () => {
  const p = createProject('Site', '', { brief: { goal: 'Sell courses', audience: 'students', constraints: '', deadline: 'Jan 15' } });
  assert.deepEqual(p.brief, { goal: 'Sell courses', audience: 'students', deadline: 'Jan 15' });
  updateProject(p.id, { brief: { constraints: 'free tools only' } });
  assert.deepEqual(findProject(p.id)!.brief, { goal: 'Sell courses', audience: 'students', constraints: 'free tools only', deadline: 'Jan 15' });
});
test('a plan JARVIS drafts does nothing until the user adopts it', () => {
  const p = createProject('Launch');
  switchProject(p.id, true);
  newConversation();
  const d = draftPlan(['Write copy', { title: 'Build page', status: 'doing' }, '   ', 'Publish'], 'Copy is half done');
  assert.equal(d?.planDraft?.steps.length, 3);
  assert.equal(findProject(p.id)!.plan, undefined);
  assert.equal(projectContext('x')?.plan?.length, 0);
  discardPlanDraft(p.id);
  assert.equal(findProject(p.id)!.planDraft, null);
  draftPlan(['One', 'Two'], 'Where we are');
  assert.equal(adoptPlanDraft(p.id), true);
  const got = findProject(p.id)!;
  assert.equal(got.plan!.length, 2);
  assert.equal(got.planDraft, null);
  assert.equal(got.statusNote, 'Where we are');
  const ov = projectOverview(got);
  assert.deepEqual([ov.total, ov.done, ov.next.map((x) => x.title)], [2, 0, ['One', 'Two']]);
  updateProject(p.id, { plan: got.plan!.map((x, i) => (i === 0 ? { ...x, status: 'done' as const } : x)) });
  const ctx = projectContext('x')!;
  assert.deepEqual(ctx.plan!.map((x) => x.title), ['Two']);
  assert.equal(ctx.statusNote, 'Where we are');
});
test('no plan can be drafted without steps or without a project', () => {
  const p = createProject('Empty');
  assert.equal(draftPlan([], 'x', p.id), null);
  assert.equal(draftPlan(['a'], 'x', 'no such project'), null);
});
