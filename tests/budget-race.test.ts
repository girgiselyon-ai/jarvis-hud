import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.js';
import { HOLD_MINUTES, closeHold, countedFilter, expireStaleHolds, reserveHold, spentMonth } from '../api/_lib/budget.js';

const month = () => new Date().toISOString().slice(0, 7);

test('concurrent reserves cannot push a provider past its monthly limit', async () => {
  const db = fakeDb();
  const now = Date.now();
  const results = await Promise.all(
    [0, 1, 2].map(() => reserveHold(db, { provider: 'openai', usd: 0.06, limitUsd: 0.1, now })),
  );
  const ok = results.filter((r) => r.ok);
  assert.equal(ok.length, 1, 'only one reservation fits under the cap');
  const spent = await spentMonth(db, 'openai', now);
  assert.ok(spent <= 0.1 + 1e-9, `spent ${spent} must not exceed the cap`);
});

test('a second reservation is refused with the monthly-limit reason', async () => {
  const db = fakeDb();
  const now = Date.now();
  const first = await reserveHold(db, { provider: 'groq', usd: 0.06, limitUsd: 0.1, now });
  assert.equal(first.ok, true);
  const second = await reserveHold(db, { provider: 'groq', usd: 0.06, limitUsd: 0.1, now });
  assert.equal(second.ok, false);
  if (!second.ok) assert.match(second.reason, /monthly limit/);
});

test('a refused reservation releases the decision lease for the next caller', async () => {
  const db = fakeDb();
  const now = Date.now();
  await reserveHold(db, { provider: 'gemini', usd: 0.5, limitUsd: 0.1, now });
  const next = await reserveHold(db, { provider: 'gemini', usd: 0.05, limitUsd: 1, now });
  assert.equal(next.ok, true, 'the lease must not stay held after a denial');
});

test('a released hold frees its budget again', async () => {
  const db = fakeDb();
  const now = Date.now();
  const held = await reserveHold(db, { provider: 'anthropic', usd: 0.1, limitUsd: 0.1, now });
  assert.equal(held.ok, true);
  if (!held.ok) return;
  await closeHold(db, held.id, 'released', now);
  assert.equal(await spentMonth(db, 'anthropic', now), 0);
  const again = await reserveHold(db, { provider: 'anthropic', usd: 0.1, limitUsd: 0.1, now });
  assert.equal(again.ok, true);
});

test('a settled hold keeps counting against the month', async () => {
  const db = fakeDb();
  const now = Date.now();
  const held = await reserveHold(db, { provider: 'openrouter', usd: 0.1, limitUsd: 0.1, now });
  assert.equal(held.ok, true);
  if (!held.ok) return;
  await closeHold(db, held.id, 'settled', now);
  const denied = await reserveHold(db, { provider: 'openrouter', usd: 0.01, limitUsd: 0.1, now });
  assert.equal(denied.ok, false);
});

test('a hold left by a dead process stops counting once it is stale', async () => {
  const db = fakeDb();
  const now = Date.now();
  const old = new Date(now - (HOLD_MINUTES + 1) * 60_000).toISOString();
  await db.collection('net_budget').insertOne({ _id: 'dead', provider: 'openai', day: old.slice(0, 10), month: month(), usd: 0.09, status: 'reserved', at: old });
  assert.equal(await spentMonth(db, 'openai', now), 0, 'a stale hold is not spend');
  const swept = await expireStaleHolds(db, now);
  assert.equal(swept, 1);
  const row: any = await db.collection('net_budget').findOne({ _id: 'dead' });
  assert.equal(row.status, 'expired');
  const fresh = await reserveHold(db, { provider: 'openai', usd: 0.1, limitUsd: 0.1, now });
  assert.equal(fresh.ok, true, 'the stale hold must not block new work');
});

test('a live hold still counts, so two calls cannot both spend the same budget', async () => {
  const db = fakeDb();
  const now = Date.now();
  await db.collection('net_budget').insertOne({ _id: 'live', provider: 'openai', day: new Date(now).toISOString().slice(0, 10), month: month(), usd: 0.09, status: 'reserved', at: new Date(now).toISOString() });
  assert.equal(await spentMonth(db, 'openai', now), 0.09);
  const denied = await reserveHold(db, { provider: 'openai', usd: 0.05, limitUsd: 0.1, now });
  assert.equal(denied.ok, false);
});

test('the read filter counts settled rows and live holds only', async () => {
  const db = fakeDb();
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  await db.collection('net_budget').insertMany?.({});
  await db.collection('net_budget').insertOne({ _id: 'a', provider: 'p', month: month(), usd: 0.01, status: 'settled', at: iso(now) });
  await db.collection('net_budget').insertOne({ _id: 'b', provider: 'p', month: month(), usd: 0.02, status: 'reserved', at: iso(now) });
  await db.collection('net_budget').insertOne({ _id: 'c', provider: 'p', month: month(), usd: 0.04, status: 'released', at: iso(now) });
  await db.collection('net_budget').insertOne({ _id: 'd', provider: 'p', month: month(), usd: 0.08, status: 'reserved', at: iso(now - (HOLD_MINUTES + 5) * 60_000) });
  const rows: any[] = await db.collection('net_budget').find({ ...countedFilter(now), month: month() }).toArray();
  const ids = rows.map((r) => r._id).sort();
  assert.deepEqual(ids, ['a', 'b']);
});
