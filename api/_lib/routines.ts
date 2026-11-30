// Routines and quiet hours. Idea inspired by Mark-LVII (CC BY-NC 4.0), see NOTICE.md. Independent TypeScript implementation.
import crypto from 'node:crypto';
import { brainAudit } from './brain.js';
import { createTask } from './tasks.js';
import { maybeDigest } from './digest.js';

type Doc = Record<string, any>;
export const TZ = 'Africa/Cairo';
export const MAX_ROUTINES = 8;
export const MAX_RUNS_PER_DAY = 10;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false });
export const localParts = (d: Date): { hm: string; day: string } => {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, day: String(p.weekday).toLowerCase().slice(0, 3) };
};
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

export interface Quiet { enabled: boolean; start: string; end: string }
export const isQuiet = (d: Date, q: Quiet | null | undefined): boolean => {
  if (!q?.enabled || !HM.test(q.start) || !HM.test(q.end)) return false;
  const m = minutesOf(localParts(d).hm);
  const a = minutesOf(q.start);
  const b = minutesOf(q.end);
  if (a === b) return false;
  return a < b ? m >= a && m < b : m >= a || m < b;
};
export const quietEnd = (from: Date, q: Quiet): Date => {
  for (let i = 1; i <= 24 * 60; i++) {
    const d = new Date(from.getTime() + i * 60000);
    if (!isQuiet(d, q)) return new Date(Math.floor(d.getTime() / 60000) * 60000);
  }
  return new Date(from.getTime() + 24 * 3600000);
};

export interface Schedule { type: 'interval' | 'daily' | 'weekly'; everyMin?: number; at?: string; day?: string }
export function validSchedule(s: Schedule): string | null {
  if (s.type === 'interval') return Number.isInteger(s.everyMin) && s.everyMin! >= 15 && s.everyMin! <= 10080 ? null : 'interval must be 15 to 10080 minutes';
  if (s.type === 'daily' || s.type === 'weekly') {
    if (!s.at || !HM.test(s.at)) return 'time must be HH:MM';
    if (s.type === 'weekly' && !DAYS.includes(String(s.day))) return 'day must be sun..sat';
    return null;
  }
  return 'unknown schedule type';
}
export function nextRun(s: Schedule, from: Date): Date {
  if (s.type === 'interval') return new Date(from.getTime() + s.everyMin! * 60000);
  const start = Math.floor(from.getTime() / 60000) * 60000 + 60000;
  for (let i = 0; i < 8 * 1440; i++) {
    const d = new Date(start + i * 60000);
    const p = localParts(d);
    if (p.hm === s.at && (s.type === 'daily' || p.day === s.day)) return d;
  }
  return new Date(from.getTime() + 86400000);
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

export async function saveRoutine(db: any, b: Doc): Promise<Doc> {
  const name = clip(b.name, 60).trim();
  const goal = clip(b.goal, 500).trim();
  if (!name || !goal) return { ok: false, error: 'name and goal are required' };
  const sched: Schedule = { type: b.schedule?.type, everyMin: b.schedule?.everyMin ? Number(b.schedule.everyMin) : undefined, at: b.schedule?.at, day: b.schedule?.day };
  const bad = validSchedule(sched);
  if (bad) return { ok: false, error: bad };
  const col = db.collection('routines');
  const count = (await col.find({}).toArray()).length;
  if (count >= MAX_ROUTINES) return { ok: false, error: `at most ${MAX_ROUTINES} routines` };
  const id = crypto.randomUUID();
  const next = nextRun(sched, new Date());
  await col.insertOne({ _id: id, name, goal, schedule: sched, enabled: true, nextRunAt: next.toISOString(), lastRunAt: null, lastTaskId: null, createdAt: new Date().toISOString() });
  await brainAudit(db, 'routine_created', '-', name);
  return { ok: true, id };
}

export async function setRoutine(db: any, id: string, action: 'enable' | 'disable' | 'delete'): Promise<Doc> {
  const col = db.collection('routines');
  const r: Doc | null = await col.findOne({ _id: id });
  if (!r) return { ok: false, error: 'routine not found' };
  if (action === 'delete') await col.deleteOne({ _id: id });
  else await col.updateOne({ _id: id }, { $set: { enabled: action === 'enable', nextRunAt: nextRun(r.schedule, new Date()).toISOString() } });
  await brainAudit(db, `routine_${action}`, '-', r.name);
  return { ok: true };
}

export async function saveQuiet(db: any, q: Doc): Promise<Doc> {
  if (!HM.test(String(q.start)) || !HM.test(String(q.end))) return { ok: false, error: 'times must be HH:MM' };
  const doc = { enabled: q.enabled === true, start: String(q.start), end: String(q.end) };
  await db.collection('net_policy').updateOne({ _id: 'quiet' }, { $set: doc }, { upsert: true });
  await brainAudit(db, 'quiet_hours_saved', '-', `${doc.enabled ? 'on' : 'off'} ${doc.start}-${doc.end}`);
  return { ok: true };
}

/** Start every routine that is due. Unprompted (interval) routines wait out quiet hours; a routine set for an exact time still runs. */
export async function runDue(db: any, now = new Date()): Promise<Doc> {
  const [rows, quiet]: [Doc[], Doc | null] = await Promise.all([db.collection('routines').find({ enabled: true }).toArray(), db.collection('net_policy').findOne({ _id: 'quiet' })]);
  const started: string[] = [];
  const deferred: string[] = [];
  const dayStart = new Date(now.getTime() - 24 * 3600000).toISOString();
  let runsToday = rows.filter((r) => r.lastRunAt && r.lastRunAt > dayStart).length;
  for (const r of rows) {
    if (!r.nextRunAt || new Date(r.nextRunAt) > now) continue;
    const exact = r.schedule.type !== 'interval';
    if (!exact && isQuiet(now, quiet as Quiet)) {
      await db.collection('routines').updateOne({ _id: r._id }, { $set: { nextRunAt: quietEnd(now, quiet as Quiet).toISOString() } });
      deferred.push(r.name);
      continue;
    }
    if (runsToday >= MAX_RUNS_PER_DAY) {
      await db.collection('routines').updateOne({ _id: r._id }, { $set: { nextRunAt: nextRun(r.schedule, now).toISOString(), lastSkipped: now.toISOString() } });
      await brainAudit(db, 'routine_skipped', '-', `${r.name}: daily run limit`);
      continue;
    }
    const t = (await createTask(db, { goal: `[routine: ${r.name}] ${r.goal}` })) as Doc;
    await db.collection('routines').updateOne({ _id: r._id }, { $set: { lastRunAt: now.toISOString(), lastTaskId: t.task?._id ?? null, nextRunAt: nextRun(r.schedule, now).toISOString() } });
    await brainAudit(db, 'routine_ran', '-', r.name);
    runsToday++;
    started.push(r.name);
  }
  let digest = false;
  try { digest = await maybeDigest(db, now); } catch { /* digest is optional */ }
  return { ok: true, started, deferred, digest };
}

export async function listRoutines(db: any): Promise<Doc> {
  const rows: Doc[] = await db.collection('routines').find({}).sort({ createdAt: 1 }).limit(20).toArray();
  const quiet: Doc | null = await db.collection('net_policy').findOne({ _id: 'quiet' });
  return { routines: rows.map((r) => ({ ...r, id: r._id })), quiet: quiet ? { enabled: quiet.enabled, start: quiet.start, end: quiet.end } : { enabled: false, start: '23:00', end: '07:00' }, tz: TZ };
}
