import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { runStart, advanceRuns } from '../api/_lib/runner.ts';
import { planCrew } from '../src/lib/roster.ts';

const CREW_GOAL = 'Research the market and write copy for a landing page comparing three competitors';

test('planCrew picks at least two specialists for the test goal', () => {
  const crew = planCrew(CREW_GOAL);
  assert.ok(crew.length >= 2, `expected a crew, got ${crew.map((a) => a.id).join(',')}`);
});

test('crew start creates a coordinating parent plus one running child per specialist', async () => {
  const db = fakeDb();
  const out = await runStart(db, CREW_GOAL, undefined, 'crew');
  assert.equal(out.ok, true, String(out.error ?? ''));
  assert.ok(Array.isArray(out.children) && out.children.length >= 2);
  const parent = await db.collection('runs').findOne({ _id: out.id });
  assert.equal(parent.status, 'coordinating');
  assert.equal(parent.mode, 'crew');
  assert.equal(parent.agent, 'Project Orchestrator');
  assert.deepEqual(parent.children, out.children);
  const kids = await db.collection('runs').find({ _id: { $in: out.children } }).toArray();
  assert.equal(kids.length, out.children.length);
  for (const k of kids) {
    assert.equal(k.status, 'running');
    assert.equal(k.parentRun, out.id);
    assert.match(k.goal, /Crew assignment: you are the/);
    assert.ok(k.maxSteps >= 2 && k.maxSteps <= 8);
  }
  const audits = await db.collection('net_audit').find({ type: 'run_started' }).toArray();
  assert.equal(audits.length, 1 + out.children.length);
});

test('crew mode refuses a goal only one specialist matches', async () => {
  const db = fakeDb();
  const out = await runStart(db, 'fix a bug in the parser function', undefined, 'crew');
  assert.equal(out.ok, false);
  assert.match(String(out.error), /one specialist/);
});

test('crew respects MAX PARALLEL: no free slots means a clear refusal', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'runner', maxActive: 2 });
  const now = new Date().toISOString();
  await db.collection('runs').insertOne({ _id: 'busy-1', goal: 'other', status: 'running', steps: [], lockUntil: 0, createdAt: now, updatedAt: now });
  await db.collection('runs').insertOne({ _id: 'busy-2', goal: 'other2', status: 'running', steps: [], lockUntil: 0, createdAt: now, updatedAt: now });
  const out = await runStart(db, CREW_GOAL, undefined, 'crew');
  assert.equal(out.ok, false);
  assert.match(String(out.error), /already going/);
});

test('crew trims to the free slots and says so on the parent card', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'runner', maxActive: 3 });
  const now = new Date().toISOString();
  await db.collection('runs').insertOne({ _id: 'busy-1', goal: 'other', status: 'running', steps: [], lockUntil: 0, createdAt: now, updatedAt: now });
  const out = await runStart(db, CREW_GOAL, undefined, 'crew');
  assert.equal(out.ok, true, String(out.error ?? ''));
  assert.equal(out.children.length, 2);
  const parent = await db.collection('runs').findOne({ _id: out.id });
  assert.match(parent.steps[0].text, /crew of 2:/);
});

test('advanceRuns merges children reports into the parent once none are running', async () => {
  const db = fakeDb();
  const now = new Date().toISOString();
  await db.collection('runs').insertOne({ _id: 'crew-1', goal: 'g', status: 'coordinating', mode: 'crew', agent: 'Project Orchestrator', children: ['crew-1-1', 'crew-1-2'], steps: [{ n: 1, kind: 'crew', text: 'crew of 2' }], maxSteps: 0, createdAt: now, updatedAt: now, lockUntil: 0 });
  await db.collection('runs').insertOne({ _id: 'crew-1-1', goal: 'g1', status: 'done', agent: 'Research Analyst', report: 'analyst report body', steps: [], createdAt: now, updatedAt: now, lockUntil: 0 });
  await db.collection('runs').insertOne({ _id: 'crew-1-2', goal: 'g2', status: 'failed', agent: 'Copywriter', error: 'brain down', steps: [], createdAt: now, updatedAt: now, lockUntil: 0 });
  const out = await advanceRuns(db);
  assert.equal(out.merged, 1);
  const parent = await db.collection('runs').findOne({ _id: 'crew-1' });
  assert.equal(parent.status, 'done');
  assert.match(parent.report, /Crew report: 1\/2 specialists finished/);
  assert.match(parent.report, /## Research Analyst\nanalyst report body/);
  assert.match(parent.report, /## Copywriter \(FAILED\)/);
  // the Memory Curator tick may already have processed the freshly merged parent in the same tick
  assert.notEqual(parent.curated, undefined);
  const audits = await db.collection('net_audit').find({ type: 'run_done' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(String(audits[0].detail), /crew merged: 1\/2/);
});

test('advanceRuns leaves a crew parent alone while a child is still running', async () => {
  const db = fakeDb();
  const now = new Date().toISOString();
  await db.collection('runs').insertOne({ _id: 'crew-2', goal: 'g', status: 'coordinating', mode: 'crew', agent: 'Project Orchestrator', children: ['crew-2-1', 'crew-2-2'], steps: [], maxSteps: 0, createdAt: now, updatedAt: now, lockUntil: 0 });
  await db.collection('runs').insertOne({ _id: 'crew-2-1', goal: 'g1', status: 'done', agent: 'A', report: 'r1', steps: [], createdAt: now, updatedAt: now, lockUntil: 0 });
  await db.collection('runs').insertOne({ _id: 'crew-2-2', goal: 'g2', status: 'running', agent: 'B', steps: [], msgs: [], maxSteps: 2, prompt: 'p', createdAt: now, updatedAt: now, lockUntil: 0 });
  const out = await advanceRuns(db);
  assert.equal(out.merged, 0);
  const parent = await db.collection('runs').findOne({ _id: 'crew-2' });
  assert.equal(parent.status, 'coordinating');
});

test('crew parent dedup: the same goal refuses while the crew is still active', async () => {
  const db = fakeDb();
  const first = await runStart(db, CREW_GOAL, undefined, 'crew');
  assert.equal(first.ok, true);
  const second = await runStart(db, CREW_GOAL, undefined, 'crew');
  assert.equal(second.ok, false);
  assert.match(String(second.error), /already/);
});
