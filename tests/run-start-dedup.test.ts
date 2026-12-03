import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { runStart } from '../api/_lib/runner.ts';

const run = (over: Record<string, unknown>) => ({
  _id: 'run-' + Math.random().toString(36).slice(2, 8),
  goal: 'build a cat facts app',
  mode: 'build',
  status: 'running',
  maxSteps: 14,
  steps: [],
  files: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...over,
});

test('the exact same goal is refused while it is already running', async () => {
  const db = fakeDb();
  const existing = run({ _id: 'run-existing-1' });
  await db.collection('runs').insertOne(existing);
  const r = await runStart(db, '  Build   a cat FACTS app ');
  assert.equal(r.ok, false);
  assert.match(String(r.error), /run-existing-1/);
  assert.match(String(r.error), /already running/);
  assert.equal(db.collection('runs').rows.length, 1);
});

test('a goal done within the last 30 minutes is also refused', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ _id: 'run-existing-2', status: 'done' }));
  const r = await runStart(db, 'build a cat facts app');
  assert.equal(r.ok, false);
  assert.match(String(r.error), /run-existing-2/);
});

test('an old done run with the same goal no longer blocks', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ status: 'done', updatedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString() }));
  const r = await runStart(db, 'build a cat facts app');
  assert.equal(r.ok, true);
  assert.ok(String(r.id).startsWith('run-'));
});

test('a different goal never collides', async () => {
  const db = fakeDb();
  await db.collection('runs').insertOne(run({ _id: 'run-existing-3' }));
  const r = await runStart(db, 'research the best vet software');
  assert.equal(r.ok, true);
});
