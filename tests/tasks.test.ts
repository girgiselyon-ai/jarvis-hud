import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { control, createTask, tick } from '../api/_lib/tasks.ts';

async function setup() {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false } });
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true, mode: 'mock', maxSensitivityAllowed: 'internal' });
  return db;
}
const run = async (db: any, id: string, max = 20) => {
  let t: any;
  for (let i = 0; i < max; i++) {
    const r = await tick(db, id);
    t = r.task;
    if (r.idle) break;
  }
  return t;
};

test('task runs plan then steps to done, labeled mock, state persisted', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'research x', maxSteps: 3 });
  const t = await run(db, task._id);
  assert.equal(t.status, 'done');
  assert.equal(t.outcome, 'mock');
  assert.equal(t.steps.length, 3);
  assert.ok(t.steps.every((s: any) => s.mock && /MOCK/.test(s.result)));
});

test('pause stops progress, resume continues, stop is final', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'g', maxSteps: 3 });
  await tick(db, task._id);
  await tick(db, task._id);
  await control(db, task._id, 'pause');
  const p = await tick(db, task._id);
  assert.equal(p.idle, true);
  assert.equal(p.task.steps.length, 1);
  await control(db, task._id, 'resume');
  await tick(db, task._id);
  await control(db, task._id, 'stop');
  assert.equal((await tick(db, task._id)).idle, true);
  assert.equal((await control(db, task._id, 'resume')).ok, false);
});

test('steer notes are stored and a kill switch fails the task visibly', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'g' });
  assert.equal((await control(db, task._id, 'steer', 'focus on cost')).ok, true);
  assert.equal((await db.collection('tasks').findOne({ _id: task._id })).notes.length, 1);
  await db.collection('net_policy').updateOne({ _id: 'global' }, { $set: { killSwitch: { active: true } } });
  const r = await tick(db, task._id);
  assert.equal(r.task.status, 'failed');
  assert.match(r.task.error, /kill switch/);
});

test('a task with an empty goal is refused', async () => {
  const db = await setup();
  assert.equal((await createTask(db, { goal: '  ' })).ok, false);
});

import { parseAgentMd, saveAgent, setAgentStatus } from '../api/_lib/agents.ts';
const MD = `---
name: Researcher
description: finds and summarizes
provider: groq
maxSteps: 2
tools: web
---
You are a careful researcher. Be brief and cite what you rely on.`;

test('markdown agent parses, bad ones are refused, secrets blocked by DLP', () => {
  const p = parseAgentMd(MD) as any;
  assert.equal(p.ok, true);
  assert.equal(p.agent.maxSteps, 2);
  assert.deepEqual(p.agent.tools, ['web']);
  assert.equal((parseAgentMd('no front matter here, just text') as any).ok, false);
  assert.equal((parseAgentMd(MD.replace('groq', 'nope')) as any).ok, false);
  assert.match((parseAgentMd(MD + '\npassword: hunter2222') as any).error, /DLP/);
});

test('agent stays DRAFT until approved, edits send it back to DRAFT, approved agent runs a task with its prompt', async () => {
  const db = await setup();
  const { id } = (await saveAgent(db, MD)) as any;
  assert.match((await createTask(db, { goal: 'x', agentId: id })).error, /DRAFT/);
  await setAgentStatus(db, id, 'approved');
  const { task } = (await createTask(db, { goal: 'x', agentId: id })) as any;
  assert.equal(task.agentName, 'Researcher');
  assert.equal(task.maxSteps, 2);
  const t = await run(db, task._id);
  assert.equal(t.status, 'done');
  assert.ok(t.steps[0].result.includes('MOCK'));
  await saveAgent(db, MD + ' More.', id);
  assert.equal((await db.collection('agents_md').findOne({ _id: id })).status, 'draft');
});
