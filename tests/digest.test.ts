import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDigest } from '../api/_lib/digest.js';
import { fakeDb } from './fakedb.js';

test('digest summarizes recent work and says when nothing ran', async () => {
  const db: any = fakeDb();
  const now = new Date('2026-12-01T05:30:00Z');
  const empty = await buildDigest(db, now);
  assert.match(empty.text, /Nothing ran overnight/);
  await db.collection('tasks').insertOne({ _id: 't1', goal: 'check prices', status: 'done', updatedAt: '2026-12-01T01:00:00Z' });
  await db.collection('runs').insertOne({ _id: 'r1', goal: 'old', status: 'done', updatedAt: '2026-11-20T01:00:00Z' });
  const d = await buildDigest(db, now);
  assert.equal(d.counts.tasks, 1);
  assert.equal(d.counts.runs, 0);
  assert.match(d.text, /check prices/);
});
