import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { usageAlertsScan, usageAlertsOpen, usageAlertAck, USAGE_THRESHOLDS } from '../api/_lib/usage-alerts.ts';
import { inbox } from '../api/_lib/inbox.ts';
import { overview } from '../api/network.ts';

const month = new Date().toISOString().slice(0, 7);
const today = new Date().toISOString().slice(0, 10);

async function seed(db: any, usd: number, limit: number) {
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real', monthlySpendLimitUsd: limit });
  if (usd > 0) await db.collection('net_budget').insertOne({ _id: 'r1', provider: 'gemini', day: today, month, usd, status: 'settled', at: new Date().toISOString() });
}

test('stage 5: crossing 25% records exactly one alert and one audit notice, once', async () => {
  const db = fakeDb();
  await seed(db, 1.3, 5); // 26%
  await usageAlertsScan(db);
  let open = await usageAlertsOpen(db);
  assert.equal(open.length, 1);
  assert.equal(open[0].pct, 25);
  assert.equal(open[0].name, 'Google Gemini');
  assert.equal(open[0].spendUsd, 1.3);
  assert.equal(open[0].limitUsd, 5);
  await usageAlertsScan(db); // idempotent
  open = await usageAlertsOpen(db);
  assert.equal(open.length, 1);
  const audits = await db.collection('net_audit').find({ type: 'usage_threshold' }).toArray();
  assert.equal(audits.length, 1);
  assert.match(audits[0].detail, /25% of the \$5 monthly limit crossed/);
});

test('stage 5: crossing 99% records all five thresholds', async () => {
  const db = fakeDb();
  await seed(db, 4.97, 5); // 99.4%
  await usageAlertsScan(db);
  const open = await usageAlertsOpen(db);
  assert.deepEqual(open.map((a: any) => a.pct).sort((x: number, y: number) => x - y), USAGE_THRESHOLDS);
});

test('stage 5: media spend counts toward the month; no limit or non-provider docs are ignored', async () => {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real', monthlySpendLimitUsd: 1 });
  await db.collection('net_policy').insertOne({ _id: 'global', monthlySpendLimitUsd: 100 }); // not a provider row
  await db.collection('media_jobs').insertOne({ _id: 'm1', provider: 'gemini', spentUsd: 0.3, createdAt: today + 'T01:00:00.000Z', state: 'SUCCEEDED' });
  await usageAlertsScan(db);
  const open = await usageAlertsOpen(db);
  assert.equal(open.length, 1); // 0.3 of $1 = 30% crosses only the 25% mark
  assert.deepEqual(open.map((a: any) => a.pct), [25]);
  assert.equal(open.filter((a: any) => a.provider === 'global').length, 0);
});

test('stage 5: an open alert is a WAITING FOR YOU inbox item; acknowledging it removes it', async () => {
  const db = fakeDb();
  await seed(db, 2.6, 5); // 52%
  await usageAlertsScan(db);
  const box = await inbox(db);
  const u = box.items.filter((i) => i.type === 'usage');
  assert.equal(u.length, 2); // 25% and 50%
  assert.equal(u[0].body?.action, 'usage_ack');
  assert.match(u[0].detail, /hard stop/);
  assert.ok(box.counts['usage'] >= 1);
  const r = await usageAlertAck(db, String(u[0].id));
  assert.deepEqual(r, { ok: true });
  const box2 = await inbox(db);
  assert.equal(box2.items.filter((i) => i.type === 'usage').length, 1);
  const ackAudits = await db.collection('net_audit').find({ type: 'usage_alert_acked' }).toArray();
  assert.equal(ackAudits.length, 1);
  assert.equal((await usageAlertAck(db, 'nope')).ok, false);
});

test('stage 5: overview serves the open alerts after scanning', async () => {
  const db = fakeDb();
  await seed(db, 4.6, 5); // 92%
  const ov = await overview(db);
  assert.ok(Array.isArray(ov.usageAlerts));
  assert.deepEqual(ov.usageAlerts.map((a: any) => a.pct).sort((x: number, y: number) => x - y), [25, 50, 75, 90]);
  // second overview does not duplicate
  const ov2 = await overview(db);
  assert.equal(ov2.usageAlerts.length, 4);
});

test('stage 5: no spend or no limit means no alerts', async () => {
  const db = fakeDb();
  await usageAlertsScan(db);
  assert.equal((await usageAlertsOpen(db)).length, 0);
  await db.collection('net_policy').insertOne({ _id: 'gemini', enabled: true, mode: 'real', monthlySpendLimitUsd: 0 });
  await usageAlertsScan(db);
  assert.equal((await usageAlertsOpen(db)).length, 0);
});
