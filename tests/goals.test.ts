import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { DEFAULT_CADENCE_DAYS, MAX_GOALS, goalAdd, goalLink, goalList, goalProgress, goalReview, goalStatus, goalsDue, progressOf, reviewDue } from '../api/_lib/goals.ts';

const audits = async (db: any) => (await db.collection('net_audit').find({}).toArray()).map((x: any) => x.type);

test('a goal needs a title and a sane review cadence', async () => {
  const db = fakeDb();
  assert.equal((await goalAdd(db, { title: '   ' })).ok, false);
  assert.equal((await goalAdd(db, { title: 'Ship v1', cadenceDays: 0 })).ok, false);
  assert.equal((await goalAdd(db, { title: 'Ship v1', cadenceDays: 400 })).ok, false);
  const g: any = await goalAdd(db, { title: 'Ship v1' });
  assert.equal(g.ok, true);
  assert.ok(g.id);
  assert.equal(g.goal.cadenceDays, DEFAULT_CADENCE_DAYS);
  assert.ok((await audits(db)).includes('goal_added'));
});

test('a goal with no measure reports unknown progress, never zero', async () => {
  const db = fakeDb();
  const g: any = await goalAdd(db, { title: 'Get fitter' });
  assert.equal(progressOf(g.goal), null);
  const p: any = await goalProgress(db, g.id, 10);
  assert.equal(p.ok, false);
  assert.match(String(p.error), /no measure/);
  const list: any = await goalList(db);
  assert.equal(list.goals[0].progress, null);
  assert.equal(list.goals[0].metric, null);
});

test('progress is the real number over the target, clamped, and it is recorded', async () => {
  const db = fakeDb();
  const g: any = await goalAdd(db, { title: 'Reach 10 clients', metric: { name: 'clients', unit: 'clients', target: 10 } });
  const a: any = await goalProgress(db, g.id, 3, 'three signed');
  assert.equal(a.ok, true);
  assert.equal(a.progress, 30);
  const b: any = await goalProgress(db, g.id, 40);
  assert.equal(b.progress, 100, 'past the target is still 100 percent, not more');
  const bad: any = await goalProgress(db, g.id, 'many');
  assert.equal(bad.ok, false);
  assert.ok((await audits(db)).includes('goal_progress'));
  const list: any = await goalList(db);
  assert.equal(list.goals[0].metric.current, 40);
  assert.equal(list.goals[0].progress, 100);
});

test('a review needs your note and it sets the next review date from the cadence', async () => {
  const db = fakeDb();
  const g: any = await goalAdd(db, { title: 'Ship v1', cadenceDays: 3 });
  const empty: any = await goalReview(db, g.id, '   ');
  assert.equal(empty.ok, false);
  assert.match(String(empty.error), /note/);
  const at = new Date('2026-12-04T21:00:00Z');
  const r: any = await goalReview(db, g.id, 'first milestone shipped', at);
  assert.equal(r.ok, true);
  const next = new Date(String(r.nextReviewAt)).getTime();
  assert.equal(next - at.getTime(), 3 * 86_400_000);
  const list: any = await goalList(db, new Date('2026-12-06T00:00:00Z'));
  assert.equal(list.goals[0].reviews.length, 1);
  assert.equal(list.goals[0].reviews[0].note, 'first milestone shipped');
  assert.equal(list.goals[0].reviewDue, false, 'not due before the next date');
  const later: any = await goalList(db, new Date('2026-12-08T00:00:00Z'));
  assert.equal(later.goals[0].reviewDue, true, 'due after it');
  assert.equal((await goalsDue(db, new Date('2026-12-08T00:00:00Z'))).length, 1);
  assert.equal((await goalsDue(db, new Date('2026-12-05T00:00:00Z'))).length, 0);
});

test('only an active goal can fall due, and status is one of three words', async () => {
  const db = fakeDb();
  const g: any = await goalAdd(db, { title: 'Ship v1', cadenceDays: 1 });
  assert.equal((await goalStatus(db, g.id, 'finished')).ok, false);
  assert.equal((await goalStatus(db, g.id, 'paused')).ok, true);
  assert.equal(reviewDue({ status: 'paused', nextReviewAt: '2020-01-01T00:00:00Z' }), false);
  assert.equal(reviewDue({ status: 'done', nextReviewAt: '2020-01-01T00:00:00Z' }), false);
  assert.equal(reviewDue({ status: 'active', nextReviewAt: '2020-01-01T00:00:00Z' }), true);
  assert.equal(reviewDue({ status: 'active', nextReviewAt: null }), false, 'a goal with no date is not silently due');
});

test('a task and a promise can be put under a goal, and they show there with their own state', async () => {
  const db = fakeDb();
  await db.collection('tasks').insertOne({ _id: 'task-1', goal: 'draft the pitch', status: 'running' });
  await db.collection('promises').insertOne({ _id: 'prom-1', text: 'send the deck', status: 'open' });
  const g: any = await goalAdd(db, { title: 'Win the account' });
  assert.equal((await goalLink(db, g.id, 'task', 'task-1')).ok, true);
  assert.equal((await goalLink(db, g.id, 'promise', 'prom-1')).ok, true);
  assert.equal((await goalLink(db, g.id, 'task', 'task-404')).ok, false);
  assert.equal((await goalLink(db, g.id, 'deal', 'task-1')).ok, false);
  assert.equal((await goalLink(db, 'goal-404', 'task', 'task-1')).ok, false);
  const list: any = await goalList(db);
  assert.equal(list.goals[0].tasks.length, 1);
  assert.equal(list.goals[0].tasks[0].id, 'task-1');
  assert.equal(list.goals[0].promises.length, 1);
  assert.equal(list.goals[0].promises[0].text, 'send the deck');
  assert.equal((await db.collection('tasks').findOne({ _id: 'task-1' })).goalId, g.id);
  assert.ok((await audits(db)).includes('goal_link'));
});

test('the goal list is capped and refuses past the cap instead of dropping the oldest', async () => {
  const db = fakeDb();
  const rows = Array.from({ length: MAX_GOALS }, (_, i) => ({ _id: `goal-x${i}`, title: `g${i}`, status: 'active' }));
  for (const r of rows) await db.collection('goals').insertOne(r);
  const over: any = await goalAdd(db, { title: 'one more' });
  assert.equal(over.ok, false);
  assert.match(String(over.error), new RegExp(String(MAX_GOALS)));
  const list: any = await goalList(db);
  assert.equal(list.goals.length, MAX_GOALS, 'nothing was deleted to make room');
});
