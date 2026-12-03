import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { collectRunResults, runsNote } from '../api/chat.ts';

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

test('collectRunResults returns the real file list and marks announced once', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'done', title: 'Dog Shelter SaaS Verification', saved: '3 file(s) in Drive JARVIS/projects/dog-x', files: ['PLAN.md', 'package.json', 'page.tsx'], report: 'All modules built.' }));
  const results = await collectRunResults(db);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'done');
  assert.equal(results[0].title, 'Dog Shelter SaaS Verification');
  assert.deepEqual(results[0].files, ['PLAN.md', 'package.json', 'page.tsx']);
  // Relay-once: the next turn does not collect it again.
  assert.deepEqual(await collectRunResults(db), []);
});

test('runsNote says the outcome was already shown, so the model never re-announces it', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'done', title: 'Dog Shelter SaaS Verification', saved: '3 file(s) in Drive JARVIS/projects/dog-x', files: ['PLAN.md', 'package.json', 'page.tsx'], report: 'All modules built.' }));
  const results = await collectRunResults(db);
  const note = await runsNote(db, results);
  assert.match(note, /RUN FINISHED \(dog-shelter-saas\)/);
  assert.match(note, /PLAN\.md, package\.json, page\.tsx/);
  assert.match(note, /already shown to him as a RUN RESULTS message/);
  assert.match(note, /one short line at most/);
});

test('a failed run is reported as failed, honestly', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'failed', error: 'step limit reached without a final report' }));
  const results = await collectRunResults(db);
  assert.equal(results[0].status, 'failed');
  assert.match(results[0].error, /step limit reached/);
  const note = await runsNote(db, results);
  assert.match(note, /RUN FAILED/);
  assert.match(note, /step limit reached/);
});

test('a running run shows as progress, never as finished', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'running' }));
  const note = await runsNote(db, []);
  assert.match(note, /RUN IN PROGRESS NOW/);
  assert.match(note, /2\/14/);
  assert.match(note, /has NOT finished/);
  // Progress is transient: not marked announced, still visible next turn.
  assert.match(await runsNote(db, []), /RUN IN PROGRESS NOW/);
});

test('no runs, no note', async () => {
  const db = fakeDb();
  assert.deepEqual(await collectRunResults(db), []);
  assert.equal(await runsNote(db, []), '');
});

test('collectRunResults with sinceMs skips runs finished before the window and leaves them unannounced', async () => {
  const db = fakeDb();
  const old = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
  await db.collection('runs').insertOne(run({ status: 'done', title: 'Old Run', saved: '1 file(s)', files: ['a.md'], updatedAt: old }));
  assert.deepEqual(await collectRunResults(db, { sinceMs: Date.now() - 24 * 3600 * 1000 }), []);
  const later = await collectRunResults(db);
  assert.equal(later.length, 1);
  assert.equal(later[0].title, 'Old Run');
  assert.deepEqual(await collectRunResults(db), []);
});
