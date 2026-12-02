import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { fakeDb } from './fakedb.ts';
import { control, createTask, tick } from '../api/_lib/tasks.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);
const seal = (provider: string, secret: string) => {
  const key = crypto.scryptSync(process.env.JARVIS_MASTER_KEY!, 'jarvis-net-v1', 32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(provider));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
};
// Stage 8: no mock dispatch exists anymore. Tasks run against a stubbed real Groq answer.
globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content: '1. step one\n2. step two\n3. step three\nQUOTE: "The Nile is the longest river in Africa."' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200, headers: { 'content-type': 'application/json' } })) as any;

async function setup() {
  const db = fakeDb();
  await db.collection('net_policy').insertOne({ _id: 'global', networkEnabled: true, killSwitch: { active: false }, paidExecutionRequiresApproval: false });
  await db.collection('net_policy').insertOne({ _id: 'groq', enabled: true, maxSensitivityAllowed: 'internal', privacyPolicyAccepted: true, pricingKnown: true, monthlySpendLimitUsd: 5 });
  await db.collection('net_credentials').insertOne({ _id: 'groq', ...seal('groq', 'gsk-task-test'), status: 'verified', last4: 'test' });
  return db;
}
const run = async (db: any, id: string, max = 20) => {
  let t: any;
  for (let i = 0; i < max; i++) {
    const r = await tick(db, id);
    t = r.task;
    if (r.idle) break;
  }
  return t;
};

test('task runs plan then steps to done against a real dispatch, state persisted', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'research x', maxSteps: 3 });
  const t = await run(db, task._id);
  assert.equal(t.status, 'done');
  assert.equal(t.outcome, 'done');
  assert.equal(t.steps.length, 3);
  assert.ok(t.steps.every((s: any) => !s.mock && /gpt-oss/.test(String(s.model))));
});

test('pause stops progress, resume continues, stop is final', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'g', maxSteps: 3 });
  await tick(db, task._id);
  await tick(db, task._id);
  await control(db, task._id, 'pause');
  const p = await tick(db, task._id);
  assert.equal(p.idle, true);
  assert.equal(p.task.steps.length, 1);
  await control(db, task._id, 'resume');
  await tick(db, task._id);
  await control(db, task._id, 'stop');
  assert.equal((await tick(db, task._id)).idle, true);
  assert.equal((await control(db, task._id, 'resume')).ok, false);
});

test('steer notes are stored and a kill switch fails the task visibly', async () => {
  const db = await setup();
  const { task } = await createTask(db, { goal: 'g' });
  assert.equal((await control(db, task._id, 'steer', 'focus on cost')).ok, true);
  assert.equal((await db.collection('tasks').findOne({ _id: task._id })).notes.length, 1);
  await db.collection('net_policy').updateOne({ _id: 'global' }, { $set: { killSwitch: { active: true } } });
  const r = await tick(db, task._id);
  assert.equal(r.task.status, 'failed');
  assert.match(r.task.error, /kill switch/);
});

test('a task with an empty goal is refused', async () => {
  const db = await setup();
  assert.equal((await createTask(db, { goal: '  ' })).ok, false);
});

import { parseAgentMd, saveAgent, setAgentStatus } from '../api/_lib/agents.ts';
const MD = `---
name: Researcher
description: finds and summarizes
provider: groq
maxSteps: 2
tools: web
---
You are a careful researcher. Be brief and cite what you rely on.`;

test('markdown agent parses, bad ones are refused, secrets blocked by DLP', () => {
  const p = parseAgentMd(MD) as any;
  assert.equal(p.ok, true);
  assert.equal(p.agent.maxSteps, 2);
  assert.deepEqual(p.agent.tools, ['web']);
  assert.equal((parseAgentMd('no front matter here, just text') as any).ok, false);
  assert.equal((parseAgentMd(MD.replace('groq', 'nope')) as any).ok, false);
  assert.match((parseAgentMd(MD + '\npassword: hunter2222') as any).error, /DLP/);
});

test('agent stays DRAFT until approved, edits send it back to DRAFT, approved agent runs a task with its prompt', async () => {
  const db = await setup();
  const { id } = (await saveAgent(db, MD)) as any;
  assert.match((await createTask(db, { goal: 'x', agentId: id })).error, /DRAFT/);
  await setAgentStatus(db, id, 'approved');
  const { task } = (await createTask(db, { goal: 'x', agentId: id })) as any;
  assert.equal(task.agentName, 'Researcher');
  assert.equal(task.maxSteps, 2);
  const t = await run(db, task._id);
  assert.equal(t.status, 'done');
  assert.ok(t.steps[0].result.length > 0 && !t.steps[0].mock);
  await saveAgent(db, MD + ' More.', id);
  assert.equal((await db.collection('agents_md').findOne({ _id: id })).status, 'draft');
});

import { setFetcher } from '../api/_lib/tasks.ts';
import { extractQuotes, htmlToText, isPrivateIp, verifyQuote, checkUrl } from '../api/_lib/research.ts';

test('quote verification is exact against the saved page, tolerant of case and spacing only', () => {
  const page = htmlToText('<html><head><title>T</title><script>x=1</script></head><body><p>The  Nile is the longest river in Africa.</p><p>It flows north.</p></body></html>');
  assert.equal(verifyQuote('the nile is the longest river in africa.', page), true);
  assert.equal(verifyQuote('The Nile is the longest river in Asia.', page), false);
  assert.deepEqual(extractQuotes('QUOTE: "The Nile is the longest river in Africa."\nrandom\nQUOTE: short'), ['The Nile is the longest river in Africa.']);
});

test('private, loopback and credentialed URLs are refused before any fetch', async () => {
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.ok(await checkUrl('http://127.0.0.1/admin'));
  assert.ok(await checkUrl('http://localhost/x'));
  assert.ok(await checkUrl('https://user:pw@example.com/'));
  assert.ok(await checkUrl('file:///etc/passwd'));
  assert.ok(await checkUrl('http://8.8.8.8:8080/'));
});

test('research task: unreadable source is reported, only exact quotes count as verified', async () => {
  const db = await setup();
  setFetcher(async () => ({ status: 200, ok: true, headers: new Map([['content-type', 'text/html']]), arrayBuffer: async () => Buffer.from('<title>Doc</title><p>The Nile is the longest river in Africa.</p>') }));
  const { task } = (await createTask(db, { goal: 'rivers', urls: ['http://8.8.8.8/a', 'http://127.0.0.1/b'] })) as any;
  assert.equal(task.kind, 'research');
  const t = await run(db, task._id);
  setFetcher(undefined);
  assert.equal(t.status, 'done');
  assert.equal(t.outcome, 'unverified'); // one source failed, so done would be a lie even with a verified quote
  assert.equal(t.report.failedSources, 1);
  assert.ok(t.steps[0].verified.length >= 1); // the stubbed model quoted the page word for word
  assert.match(t.steps[1].error, /private/);
});

import { buildReport } from '../api/_lib/tasks.ts';
test('outcome: done only when every quote is verified, otherwise unverified', () => {
  const ok = { steps: [{ url: 'a', verified: ['q'], unverified: [] }] };
  assert.equal(buildReport(ok).outcome, 'done');
  assert.equal(buildReport({ steps: [{ url: 'a', verified: ['q'], unverified: ['bad'] }] }).outcome, 'unverified');
  assert.equal(buildReport({ steps: [{ url: 'a', verified: [], unverified: [] }] }).outcome, 'unverified');
  assert.equal(buildReport({ steps: [{ url: 'a', verified: ['q'], unverified: [], error: 'x' }] }).outcome, 'unverified');
  // A legacy mock:true field is ignored now that no mock dispatch exists: the report only counts verified quotes.
  assert.equal(buildReport({ mock: true, steps: [{ url: 'a', verified: ['q'], unverified: [] }] }).outcome, 'done');
  assert.equal(buildReport({ steps: [{ url: 'a', verified: [], unverified: ['q'] }] }).outcome, 'unverified');
});

import { isQuiet, nextRun, quietEnd, runDue, saveQuiet, saveRoutine, validSchedule, localParts } from '../api/_lib/routines.ts';
const Q = { enabled: true, start: '23:00', end: '07:00' };

test('quiet hours wrap midnight in Cairo time', () => {
  // January: Cairo is UTC+2
  assert.equal(isQuiet(new Date('2026-01-10T21:30:00Z'), Q), true); // 23:30 local
  assert.equal(isQuiet(new Date('2026-01-10T04:59:00Z'), Q), true); // 06:59 local
  assert.equal(isQuiet(new Date('2026-01-10T05:00:00Z'), Q), false); // 07:00 local
  assert.equal(isQuiet(new Date('2026-01-10T12:00:00Z'), Q), false);
  assert.equal(isQuiet(new Date('2026-01-10T21:30:00Z'), { ...Q, enabled: false }), false);
  assert.equal(quietEnd(new Date('2026-01-10T22:00:00Z'), Q).toISOString(), '2026-01-11T05:00:00.000Z');
});

test('schedules validate and compute the next run', () => {
  assert.ok(validSchedule({ type: 'interval', everyMin: 5 }));
  assert.ok(validSchedule({ type: 'daily', at: '25:00' }));
  assert.equal(validSchedule({ type: 'weekly', at: '17:00', day: 'fri' }), null);
  const n = nextRun({ type: 'daily', at: '08:30' }, new Date('2026-01-10T10:00:00Z'));
  assert.equal(n.toISOString(), '2026-01-11T06:30:00.000Z');
  const w = nextRun({ type: 'weekly', at: '17:00', day: 'fri' }, new Date('2026-01-10T10:00:00Z'));
  assert.equal(localParts(w).day, 'fri');
});

test('due routines start a task; interval waits out quiet hours, exact-time still runs', async () => {
  const db = await setup();
  await saveQuiet(db, Q);
  const a = (await saveRoutine(db, { name: 'Poll', goal: 'check news', schedule: { type: 'interval', everyMin: 30 } })) as any;
  const b = (await saveRoutine(db, { name: 'Report', goal: 'weekly report', schedule: { type: 'daily', at: '23:30' } })) as any;
  const past = new Date('2026-01-10T21:00:00Z').toISOString(); // 23:00 local, quiet
  await db.collection('routines').updateOne({ _id: a.id }, { $set: { nextRunAt: past } });
  await db.collection('routines').updateOne({ _id: b.id }, { $set: { nextRunAt: past } });
  const r = await runDue(db, new Date('2026-01-10T21:30:00Z'));
  assert.deepEqual(r.started, ['Report']);
  assert.deepEqual(r.deferred, ['Poll']);
  assert.equal(db.collection('tasks').rows.length, 1);
  assert.equal((await db.collection('routines').findOne({ _id: a.id })).nextRunAt, '2026-01-11T05:00:00.000Z');
});

import { cronAuthorized } from '../api/tasks.ts';
import { advanceTasks } from '../api/_lib/tasks.ts';
test('cron door: wrong, missing or short secret is rejected; right one passes', () => {
  const S = 'a'.repeat(40);
  assert.equal(cronAuthorized(S, S), true);
  assert.equal(cronAuthorized(`Bearer ${S}`, S), true);
  assert.equal(cronAuthorized('b'.repeat(40), S), false);
  assert.equal(cronAuthorized(undefined, S), false);
  assert.equal(cronAuthorized('', ''), false);
  assert.equal(cronAuthorized('short', 'short'), false);
  assert.equal(cronAuthorized(S, undefined), false);
});

test('scheduler run: due routine starts a task and the task finishes without the HUD', async () => {
  const db = await setup();
  const a = (await saveRoutine(db, { name: 'Nightly', goal: 'tidy', schedule: { type: 'daily', at: '09:00' } })) as any;
  await db.collection('routines').updateOne({ _id: a.id }, { $set: { nextRunAt: new Date(Date.now() - 1000).toISOString() } });
  const r = await runDue(db);
  assert.deepEqual(r.started, ['Nightly']);
  await advanceTasks(db, 20);
  const t = db.collection('tasks').rows[0];
  assert.equal(t.status, 'done');
});
