import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pumpRun } from '../src/lib/runPump.ts';

const realFetch = globalThis.fetch;

const mockFetch = (payloads: Array<Record<string, unknown>>) => {
  let calls = 0;
  globalThis.fetch = (async () => {
    const payload = payloads[Math.min(calls, payloads.length - 1)];
    calls += 1;
    return { json: async () => payload } as Response;
  }) as typeof fetch;
  return () => calls;
};

test.afterEach(() => { globalThis.fetch = realFetch; });

test('the pump steps until the run leaves running, then stops', async () => {
  const calls = mockFetch([{ run: { id: 'run-1', status: 'done' } }]);
  const seen: string[] = [];
  await pumpRun('run-1', { onUpdate: (r) => seen.push(r.status) });
  assert.equal(calls(), 1);
  assert.deepEqual(seen, ['done']);
});

test('a shared-brain wait is reported, waited out, then cleared', async () => {
  mockFetch([
    { retryAfter: 1, note: 'brain busy' },
    { run: { id: 'run-2', status: 'done' } },
  ]);
  const notes: string[] = [];
  await pumpRun('run-2', { onWait: (n) => notes.push(n) });
  assert.match(notes[0], /brain busy/);
  assert.match(notes[0], /Waiting 1s/);
  assert.equal(notes[notes.length - 1], '');
});

test('a second pump for the same run in this tab never double-steps', async () => {
  const calls = mockFetch([{ run: { id: 'run-3', status: 'done' } }]);
  const first = pumpRun('run-3');
  const second = pumpRun('run-3');
  await Promise.all([first, second]);
  assert.equal(calls(), 1);
});
