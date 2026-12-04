import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { acquireLock, withLock } from '../api/_lib/locks.js';
import { withIdempotency } from '../api/_lib/idempotency.js';

const T0 = Date.parse('2026-12-04T10:00:00.000Z');

test('two runs cannot hold the same lock, and the second is told busy', async () => {
  const db = fakeDb() as any;
  const first = await acquireLock(db, 'gw-refresh', 60000, T0);
  assert.ok(first);
  const second = await acquireLock(db, 'gw-refresh', 60000, T0 + 1000);
  assert.equal(second, null);
  await first!.release();
  const third = await acquireLock(db, 'gw-refresh', 60000, T0 + 2000);
  assert.ok(third, 'after a release the lock is free again');
});

test('a lock left by a dead process expires and is taken over', async () => {
  const db = fakeDb() as any;
  const first = await acquireLock(db, 'drive-write', 5000, T0);
  assert.ok(first);
  const late = await acquireLock(db, 'drive-write', 5000, T0 + 6000);
  assert.ok(late, 'the stale lock is taken over after its expiry');
  assert.notEqual(late!.owner, first!.owner);
});

test('withLock releases even when the work throws, and reports busy instead of running', async () => {
  const db = fakeDb() as any;
  await assert.rejects(withLock(db, 'job', 60000, async () => { throw new Error('boom'); }));
  const again = await withLock(db, 'job', 60000, async () => 'ok');
  assert.equal(again.ok, true, 'the lock was released after the failure');
  const held = await acquireLock(db, 'job', 60000);
  assert.ok(held);
  const blocked = await withLock(db, 'job', 60000, async () => 'never');
  assert.deepEqual(blocked, { ok: false, reason: 'busy' });
});

test('the same idempotency key returns the stored result and never runs twice', async () => {
  const db = fakeDb() as any;
  let runs = 0;
  const run = () => withIdempotency(db, { scope: 'gw_send', key: 'draft-42', now: T0 }, async () => { runs += 1; return { sent: true, id: 'msg-1' }; });
  const a = await run();
  const b = await run();
  assert.equal(runs, 1);
  assert.equal(a.replayed, false);
  assert.equal(b.replayed, true);
  assert.deepEqual(b.result, { sent: true, id: 'msg-1' });
});

test('a different key or a different scope runs on its own', async () => {
  const db = fakeDb() as any;
  let runs = 0;
  const mk = (scope: string, key: string) => withIdempotency(db, { scope, key, now: T0 }, async () => { runs += 1; return runs; });
  await mk('gw_send', 'a');
  await mk('gw_send', 'b');
  await mk('media_save', 'a');
  assert.equal(runs, 3);
});

test('a failed run leaves no claim, so the same key can be tried again', async () => {
  const db = fakeDb() as any;
  let runs = 0;
  await assert.rejects(withIdempotency(db, { scope: 'gw_send', key: 'k', now: T0 }, async () => { runs += 1; throw new Error('network'); }));
  const second = await withIdempotency(db, { scope: 'gw_send', key: 'k', now: T0 + 1000 }, async () => { runs += 1; return 'ok'; });
  assert.equal(runs, 2);
  assert.equal(second.replayed, false);
  assert.equal(second.result, 'ok');
});
