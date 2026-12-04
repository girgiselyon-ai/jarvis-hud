import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { readRecentAudit, writeAudit } from '../api/_lib/data/audit.js';
import { brainAudit } from '../api/_lib/brain.js';

const T0 = Date.parse('2026-12-04T10:00:00.000Z');

test('a line is written with its time, type, target and a capped detail', async () => {
  const db = fakeDb() as any;
  await writeAudit(db, { type: 'dispatch_ok', target: 'gemini', detail: 'x'.repeat(400) }, T0);
  const rows = await readRecentAudit(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, 'dispatch_ok');
  assert.equal(rows[0].at, new Date(T0).toISOString());
  assert.equal(String(rows[0].detail).length, 160, 'the detail is capped, not dropped');
});

test('a machine code travels with the line and nothing else is invented', async () => {
  const db = fakeDb() as any;
  await writeAudit(db, { type: 'dispatch_denied', target: 'openai', detail: 'budget', code: 'budget_exhausted' }, T0);
  const [row] = await readRecentAudit(db);
  assert.equal(row.code, 'budget_exhausted');
  assert.deepEqual(Object.keys(row).sort(), ['at', 'code', 'detail', 'target', 'type']);
});

test('a broken store never breaks the caller', async () => {
  const broken = { collection: () => ({ insertOne: async () => { throw new Error('store down'); } }) };
  await assert.doesNotReject(writeAudit(broken as any, { type: 'x', target: 'y' }));
  await assert.doesNotReject(brainAudit(broken as any, 'x', 'y', 'z'));
});

test('the trail reads newest first', async () => {
  const db = fakeDb() as any;
  await writeAudit(db, { type: 'a', target: 't', at: new Date(T0).toISOString() }, T0);
  await writeAudit(db, { type: 'b', target: 't', at: new Date(T0 + 60000).toISOString() }, T0);
  const rows = await readRecentAudit(db);
  assert.deepEqual(rows.map((r) => r.type), ['b', 'a']);
});

test('brainAudit keeps a code when a caller passes one', async () => {
  const db = fakeDb() as any;
  await brainAudit(db, 'dispatch_failed', 'groq', 'boom', { code: 'rate_limit' });
  const [row] = await readRecentAudit(db);
  assert.equal(row.code, 'rate_limit');
  assert.equal(row.target, 'groq');
});
