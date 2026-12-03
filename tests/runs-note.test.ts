import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { runsNote } from '../api/chat.ts';

const run = (over: Record<string, unknown>) => ({
  _id: 'run-' + Math.random().toString(36).slice(2, 8),
  goal: 'build a dog shelter app',
  project: 'dog-shelter-saas',
  mode: 'build',
  status: 'running',
  maxSteps: 14,
  steps: [{ n: 1 }, { n: 2 }],
  files: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...over,
});

test('a finished run is announced once, with the real file list', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'done', title: 'Dog Shelter SaaS Verification', saved: '3 file(s) in Drive JARVIS/projects/dog-x', files: ['PLAN.md', 'package.json', 'page.tsx'], report: 'All modules built.' }));
  const note = await runsNote(db);
  assert.match(note, /RUN RESULTS TO RELAY FIRST/);
  assert.match(note, /RUN FINISHED \(dog-shelter-saas\)/);
  assert.match(note, /PLAN\.md, package\.json, page\.tsx/);
  assert.match(note, /unverified beyond the file list/);
  // Relay-once: the next turn does not repeat it.
  const again = await runsNote(db);
  assert.equal(again, '');
});

test('a failed run is reported as failed, honestly', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'failed', error: 'step limit reached without a final report' }));
  const note = await runsNote(db);
  assert.match(note, /RUN FAILED/);
  assert.match(note, /step limit reached/);
});

test('a running run shows as progress, never as finished', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'running' }));
  const note = await runsNote(db);
  assert.match(note, /RUN IN PROGRESS NOW/);
  assert.match(note, /2\/14/);
  assert.match(note, /has NOT finished/);
  // Progress is transient: not marked announced, still visible next turn.
  assert.match(await runsNote(db), /RUN IN PROGRESS NOW/);
});

test('no runs, no note', async () => {
  const db = fakeDb();
  assert.equal(await runsNote(db), '');
});
