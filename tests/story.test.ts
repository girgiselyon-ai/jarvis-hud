import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, mockFrames, pickRun, replayFrames, storyFromRun } from '../src/lib/story.ts';

const t0 = '2026-11-30T10:00:00Z';
test('live story follows the real run steps', () => {
  const run = { goal: 'build x', status: 'running', maxSteps: 14, createdAt: t0, steps: [{ kind: 'search', text: 'q' }, { kind: 'write', text: 'PLAN.md (10 chars)' }, { kind: 'write', text: 'a.ts (5 chars)' }] };
  const s = storyFromRun(run);
  assert.equal(s.source, 'live');
  assert.equal(s.active, 3);
  assert.equal(s.step, 3);
  assert.equal(s.stages[1].status, 'done');
  assert.equal(s.stages[3].status, 'active');
  assert.equal(s.done, false);
});
test('a pending pull request makes the approval stage wait, an opened one finishes the story', () => {
  const run = { goal: 'g', status: 'done', maxSteps: 10, createdAt: t0, steps: [{ kind: 'write', text: 'PLAN.md' }, { kind: 'write', text: 'a.ts' }, { kind: 'finish' }] };
  const w = storyFromRun(run, [{ status: 'pending_approval', createdAt: '2026-11-30T11:00:00Z' }]);
  assert.equal(w.waiting, true);
  assert.equal(w.stages[4].status, 'waiting');
  assert.equal(w.done, false);
  const d = storyFromRun(run, [{ status: 'done', createdAt: '2026-11-30T11:00:00Z' }]);
  assert.equal(d.done, true);
  assert.equal(d.stages[5].status, 'done');
  const old = storyFromRun(run, [{ status: 'pending_approval', createdAt: '2026-11-29T11:00:00Z' }]);
  assert.equal(old.waiting, false);
  const none = storyFromRun(run);
  assert.equal(none.done, true);
  assert.equal(none.stages[4].status, 'skipped');
});
test('pickRun ignores old runs and prefers a running one; mock frames hold at approval then finish', () => {
  const now = new Date('2026-11-30T12:00:00Z').getTime();
  assert.equal(pickRun([{ createdAt: '2026-11-20T00:00:00Z' }], now), null);
  assert.equal(pickRun([{ createdAt: '2026-11-30T11:00:00Z', status: 'done', id: 'a' }, { createdAt: '2026-11-30T09:00:00Z', status: 'running', id: 'b' }], now)?.id, 'b');
  for (const sc of SCENARIOS) {
    const f = mockFrames(sc);
    assert.ok(f.every((x) => x.source === 'mock'));
    assert.ok(f.filter((x) => x.waiting).length >= 3);
    assert.equal(f[f.length - 1].done, true);
    assert.equal(f[f.length - 1].step, sc.maxSteps);
  }
});
test('replay builds one frame per recorded step from a real run, all marked replay', () => {
  const run = { goal: 'g', status: 'done', maxSteps: 10, createdAt: t0, steps: [{ kind: 'search', text: 'q' }, { kind: 'write', text: 'a.ts' }, { kind: 'write', text: 'b.ts' }, { kind: 'finish' }] };
  const f = replayFrames(run);
  assert.equal(f.length, 4);
  assert.ok(f.every((x) => x.replay && x.source === 'live'));
  assert.equal(f[0].step, 1);
  assert.equal(f[f.length - 1].done, true);
  const g = replayFrames(run, [{ status: 'done', createdAt: '2026-11-30T11:00:00Z' }]);
  assert.equal(g[g.length - 1].done, true);
});

import { storyFromActivity, narrateStep } from '../src/lib/story.ts';
test('chat prompt story follows the real trace and is never mock', () => {
  const a = storyFromActivity('hello', [{ label: 'Request received', detail: 'hello', status: 'done' }], true);
  assert.equal(a.source, 'live'); assert.equal(a.active, 0); assert.equal(a.done, false);
  const b = storyFromActivity('hello', [{ label: 'Request received', detail: '', status: 'done' }, { label: 'Memory recalled', detail: 'no active project', status: 'done' }, { label: 'Route: STANDARD', detail: 'gemini-x: simple', status: 'done' }], true);
  assert.equal(b.active, 3); assert.equal(b.stages[3].status, 'active'); assert.equal(b.stages[2].status, 'done');
  const c = storyFromActivity('hello', [...[{ label: 'Route: STANDARD', detail: 'g: x', status: 'done' }, { label: 'Reply composed', detail: '5 chars', status: 'done' }]], false);
  assert.equal(c.done, true); assert.equal(c.stages[4].status, 'skipped');
  const d = storyFromActivity('hi', [{ label: 'Error', detail: 'x', status: 'warn' }], false);
  assert.equal(d.halted, true);
});
test('narration only states what a step records', () => {
  const mockOk = /mock brain|simulated/; // any of the honest mock-brain phrases
  for (let i = 0; i < 20; i++) assert.match(narrateStep('Mock brain (no real model called)', ''), mockOk);
  // variety pools: any of the honest tool-failure phrases is acceptable, across many draws
  const failOk = /did not complete|did not go through|failed to finish/;
  for (let i = 0; i < 20; i++) assert.match(narrateStep('Tool: drive_list', 'failed'), failOk);
  assert.equal(narrateStep('Something else', ''), '');
});
