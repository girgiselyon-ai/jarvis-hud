import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStep, fileSlug } from '../api/_lib/runner.ts';

test('parseStep accepts the three actions', () => {
  assert.deepEqual(parseStep('ok {"action":"search","query":" react 19 "} done'), { ok: true, step: { action: 'search', query: 'react 19' } });
  assert.equal(parseStep('{"action":"fetch","url":"https://example.com/a"}').ok, true);
  assert.equal(parseStep('{"action":"finish","title":"T","report":"' + 'x'.repeat(30) + '"}').ok, true);
});
test('parseStep rejects junk and unsafe schemes', () => {
  assert.equal(parseStep('no json').ok, false);
  assert.equal(parseStep('{"action":"fetch","url":"file:///etc/passwd"}').ok, false);
  assert.equal(parseStep('{"action":"shell","cmd":"ls"}').ok, false);
  assert.equal(parseStep('{"action":"finish","report":"short"}').ok, false);
});
test('fileSlug is safe', () => { assert.equal(fileSlug('../Hi There!!'), 'hi-there'); assert.equal(fileSlug('***'), 'report'); });
test('parseStep write action: flat safe names only', () => {
  assert.equal(parseStep('{"action":"write","name":"index.html","content":"<p>hi</p>"}').ok, true);
  assert.equal(parseStep('{"action":"write","name":"../x.html","content":"a"}').ok, false);
  assert.equal(parseStep('{"action":"write","name":"run.sh","content":"a"}').ok, false);
  assert.equal(parseStep('{"action":"write","name":"a/b.js","content":"a"}').ok, false);
});
test('FILE_RE accepts a .fix suffix name', async () => {
  const { FILE_RE } = await import('../api/_lib/runner.ts');
  assert.equal(FILE_RE.test('index.fix3.html'), true);
});
test('parseStep mcp action validates ids', () => {
  assert.equal(parseStep('{"action":"mcp","server":"context7","tool":"resolve-library-id","args":{"q":"x"}}').ok, true);
  assert.equal(parseStep('{"action":"mcp","server":"../x","tool":"t"}').ok, false);
});

test('a run that finishes as draft after review writes the run_done audit like the normal finish path', async () => {
  const { fakeDb } = await import('./fakedb.ts');
  const { runStep } = await import('../api/_lib/runner.ts');
  const db = fakeDb();
  const steps = Array.from({ length: 14 }, (_, i) => ({ n: i + 1, kind: 'write', text: 's' }));
  await db.collection('runs').insertOne({
    _id: 'run-draft', goal: 'g', project: 'p', agent: 'developer', mode: 'build',
    status: 'running', lockUntil: 0, steps, msgs: [], maxSteps: 14,
    draftReport: 'draft report long enough to matter', files: ['a.md'], folder: 'f',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  const out = await runStep(db, 'run-draft');
  assert.equal(out.ok, true);
  assert.equal(out.run.status, 'done');
  const audits = await db.collection('net_audit').find({ type: 'run_done' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(String(audits[0].detail), /draft after review/);
});

test('trailingRetryCount counts only the newest consecutive retries', async () => {
  const { trailingRetryCount } = await import('../api/_lib/runner.ts');
  assert.equal(trailingRetryCount([]), 0);
  assert.equal(trailingRetryCount([{ kind: 'retry' }, { kind: 'retry' }]), 2);
  assert.equal(trailingRetryCount([{ kind: 'retry' }, { kind: 'write' }, { kind: 'retry' }]), 1);
  assert.equal(trailingRetryCount([{ kind: 'write' }]), 0);
});

test('a build run refuses to start when its project folder cannot be created', async () => {
  const { fakeDb } = await import('./fakedb.ts');
  const { runStart } = await import('../api/_lib/runner.ts');
  const db = fakeDb();
  const r = await runStart(db, 'build a dog shelter landing page', undefined, 'build', { name: 'dog-shelter' });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /project folder/);
});
