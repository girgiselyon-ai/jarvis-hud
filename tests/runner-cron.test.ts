import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { advanceRuns } from '../api/_lib/runner.ts';

type Doc = Record<string, any>;

const seedRun = (over: Doc = {}): Doc => ({
  _id: 'r1', goal: 'research x', mode: 'research', project: '', agent: 'Developer', prompt: '',
  status: 'running', maxSteps: 4, steps: [], msgs: [], files: [], folder: '',
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lockUntil: 0, ...over,
});

const noBrainKeys = () => {
  for (const k of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'API_KEY']) delete process.env[k];
};

test('advanceRuns: a run the browser holds (lockUntil in the future) is skipped, never double-stepped', async () => {
  noBrainKeys();
  const db = fakeDb();
  db.collection('runs').insertOne(seedRun({ lockUntil: Date.now() + 30_000 }));
  const out = await advanceRuns(db);
  assert.equal(out.advanced.length, 0);
  assert.equal(out.skipped.length, 1);
  assert.match(out.skipped[0].why, /another driver holds it/);
  const r = await db.collection('runs').findOne({ _id: 'r1' });
  assert.equal(r.steps.length, 0);
  assert.ok(r.lockUntil > Date.now(), 'lock untouched');
});

test('advanceRuns: with no brain keys the run is skipped with the brain reason, lock cleared', async () => {
  noBrainKeys();
  const db = fakeDb();
  db.collection('runs').insertOne(seedRun());
  const out = await advanceRuns(db);
  assert.equal(out.advanced.length, 0);
  assert.equal(out.skipped.length, 1);
  assert.ok(out.skipped[0].why.length > 3);
  const r = await db.collection('runs').findOne({ _id: 'r1' });
  assert.ok(r.lockUntil <= Date.now(), 'lock released for the next tick');
});

test('advanceRuns: a run at its step limit with a draft report finishes exactly like the browser path', async () => {
  noBrainKeys();
  const db = fakeDb();
  db.collection('runs').insertOne(seedRun({
    steps: [{ n: 1, kind: 'search', text: 'a' }, { n: 2, kind: 'search', text: 'b' }, { n: 3, kind: 'search', text: 'c' }, { n: 4, kind: 'search', text: 'd' }],
    draftReport: 'Findings: ' + 'x'.repeat(40),
  }));
  const out = await advanceRuns(db);
  assert.equal(out.advanced.length, 1);
  assert.equal(out.advanced[0].status, 'done');
  const r = await db.collection('runs').findOne({ _id: 'r1' });
  assert.equal(r.status, 'done');
  assert.match(r.report, /self-review pass ran out of steps/);
});

test('advanceRuns: finished and stopped runs are left alone, audit line is always written', async () => {
  noBrainKeys();
  const db = fakeDb();
  db.collection('runs').insertOne(seedRun({ _id: 'rd', status: 'done' }));
  db.collection('runs').insertOne(seedRun({ _id: 'rs', status: 'stopped' }));
  const out = await advanceRuns(db);
  assert.equal(out.advanced.length, 0);
  assert.equal(out.skipped.length, 0);
  const audits = db.collection('net_audit').rows.filter((a: Doc) => a.type === 'runner_cron_tick');
  assert.equal(audits.length, 1);
});

test('advanceRuns: maxRuns bounds the batch', async () => {
  noBrainKeys();
  const db = fakeDb();
  for (let i = 0; i < 4; i++) db.collection('runs').insertOne(seedRun({ _id: `r${i}`, lockUntil: Date.now() + 30_000 }));
  const out = await advanceRuns(db, { maxRuns: 2 });
  assert.equal(out.skipped.length, 2);
});
