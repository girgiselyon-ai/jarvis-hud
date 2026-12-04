/** Goals: a long-term aim with a measure, a review cadence, and the tasks and promises that sit under it.
 *
 *  Everything here is recorded, never invented. A progress number is written by the owner (or read from a linked
 *  row), a review is a dated note he wrote, and a goal is never marked done by JARVIS on its own. A goal with no
 *  measure shows progress as unknown rather than a made-up percentage.
 */
import crypto from 'node:crypto';
import { collection } from './data/collections.js';
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;

const goalsCol = (db: any): any => collection(db, 'goals').raw;
const tasksCol = (db: any): any => collection(db, 'tasks').raw;
const promisesCol = (db: any): any => collection(db, 'promises').raw;

export const STATUSES = ['active', 'paused', 'done'] as const;
export type GoalStatus = (typeof STATUSES)[number];
export const MAX_GOALS = 50;
export const DEFAULT_CADENCE_DAYS = 7;

const now = () => new Date().toISOString();
const clip = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const day = 86_400_000;

/** Progress as a whole percentage, or null when there is no measure to divide by. Never a guess. */
export function progressOf(g: Doc): number | null {
  const target = num(g?.metric?.target);
  const current = num(g?.metric?.current);
  if (target === null || current === null || target <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((current / target) * 100)));
}

export function nextReviewAt(from: Date, cadenceDays: number): string {
  return new Date(from.getTime() + Math.max(1, Math.min(365, cadenceDays)) * day).toISOString();
}

export function reviewDue(g: Doc, at: Date = new Date()): boolean {
  if (String(g?.status ?? 'active') !== 'active') return false;
  const due = g?.nextReviewAt ? new Date(g.nextReviewAt).getTime() : NaN;
  return Number.isFinite(due) && due <= at.getTime();
}

export async function goalAdd(db: any, b: Doc): Promise<Doc> {
  const title = clip(b?.title, 200);
  if (!title) return { ok: false, error: 'a goal needs a title' };
  const col = goalsCol(db);
  if ((await col.countDocuments({})) >= MAX_GOALS) return { ok: false, error: `at most ${MAX_GOALS} goals` };
  const cadenceDays = num(b?.cadenceDays) ?? DEFAULT_CADENCE_DAYS;
  if (cadenceDays < 1 || cadenceDays > 365) return { ok: false, error: 'the review cadence is between 1 and 365 days' };
  const metricName = clip(b?.metric?.name, 80);
  const metric = metricName
    ? { name: metricName, unit: clip(b?.metric?.unit, 20), target: num(b?.metric?.target), current: num(b?.metric?.current) ?? 0 }
    : null;
  const createdAt = now();
  const id = 'goal-' + crypto.randomBytes(6).toString('hex');
  const goal = {
    title,
    why: clip(b?.why, 1000),
    metric,
    cadenceDays,
    dueAt: b?.dueAt ? clip(b.dueAt, 40) : null,
    status: 'active' as GoalStatus,
    createdAt,
    lastReviewAt: null as string | null,
    nextReviewAt: nextReviewAt(new Date(), cadenceDays),
    reviews: [] as Doc[],
    links: [] as Doc[],
  };
  await col.insertOne({ _id: id, ...(goal as Doc) });
  await brainAudit(db, 'goal_added', id, `${title}${metricName ? ` (measure: ${metricName})` : ' (no measure)'}`);
  return { ok: true, id, goal };
}

async function load(db: any, idRaw: unknown): Promise<{ goal: Doc | null; id: string }> {
  const id = clip(idRaw, 60);
  if (!id) return { goal: null, id };
  return { goal: await goalsCol(db).findOne({ _id: id }), id };
}

export async function goalList(db: any, at: Date = new Date()): Promise<Doc> {
  const rows: Doc[] = await goalsCol(db).find({}).sort({ createdAt: -1 }).toArray();
  const tasks: Doc[] = await tasksCol(db).find({}).toArray();
  const promises: Doc[] = await promisesCol(db).find({}).toArray();
  return {
    goals: rows.map((g) => ({
      id: g._id,
      title: g.title,
      why: g.why ?? '',
      status: g.status ?? 'active',
      metric: g.metric ?? null,
      progress: progressOf(g),
      cadenceDays: g.cadenceDays ?? DEFAULT_CADENCE_DAYS,
      dueAt: g.dueAt ?? null,
      createdAt: g.createdAt ?? null,
      lastReviewAt: g.lastReviewAt ?? null,
      nextReviewAt: g.nextReviewAt ?? null,
      reviewDue: reviewDue(g, at),
      reviews: Array.isArray(g.reviews) ? g.reviews.slice(-5) : [],
      tasks: tasks.filter((t) => t.goalId === g._id).map((t) => ({ id: t._id, goal: t.goal ?? '', status: t.status ?? '' })),
      promises: promises.filter((p) => p.goalId === g._id).map((p) => ({ id: p._id, text: p.text ?? '', status: p.status ?? '' })),
    })),
  };
}

export async function goalProgress(db: any, idRaw: unknown, currentRaw: unknown, noteRaw?: unknown): Promise<Doc> {
  const { goal, id } = await load(db, idRaw);
  if (!goal) return { ok: false, error: 'no such goal' };
  const current = num(currentRaw);
  if (current === null) return { ok: false, error: 'progress needs a number' };
  if (!goal.metric?.name) return { ok: false, error: 'this goal has no measure, so there is nothing to count. Add a measure first.' };
  const note = clip(noteRaw, 500);
  // The whole measure is written back rather than a dotted path, so the row reads the same on every store.
  await goalsCol(db).updateOne({ _id: id }, { $set: { metric: { ...goal.metric, current }, updatedAt: now() } });
  await brainAudit(db, 'goal_progress', id, `${goal.title}: ${current}${goal.metric.unit ? ' ' + goal.metric.unit : ''}${note ? ` - ${note}` : ''}`);
  return { ok: true, current, progress: progressOf({ ...goal, metric: { ...goal.metric, current } }) };
}

export async function goalReview(db: any, idRaw: unknown, noteRaw: unknown, at: Date = new Date()): Promise<Doc> {
  const { goal, id } = await load(db, idRaw);
  if (!goal) return { ok: false, error: 'no such goal' };
  const note = clip(noteRaw, 1000);
  if (!note) return { ok: false, error: 'a review needs your note: what changed, and what is next' };
  const review = { at: at.toISOString(), note, progress: progressOf(goal) };
  const next = nextReviewAt(at, num(goal.cadenceDays) ?? DEFAULT_CADENCE_DAYS);
  const reviews = Array.isArray(goal.reviews) ? [...goal.reviews, review].slice(-50) : [review];
  await goalsCol(db).updateOne({ _id: id }, { $set: { reviews, lastReviewAt: review.at, nextReviewAt: next, updatedAt: review.at } });
  await brainAudit(db, 'goal_reviewed', id, `${goal.title}: ${note.slice(0, 120)}`);
  return { ok: true, review, nextReviewAt: next };
}

export async function goalStatus(db: any, idRaw: unknown, statusRaw: unknown): Promise<Doc> {
  const { goal, id } = await load(db, idRaw);
  if (!goal) return { ok: false, error: 'no such goal' };
  const status = String(statusRaw ?? '') as GoalStatus;
  if (!STATUSES.includes(status)) return { ok: false, error: 'status must be active, paused or done' };
  await goalsCol(db).updateOne({ _id: id }, { $set: { status, updatedAt: now() } });
  await brainAudit(db, 'goal_status', id, `${goal.title}: ${status}`);
  return { ok: true, status };
}

/** Put an existing task or promise under a goal. The row keeps its own record; this only adds the link. */
export async function goalLink(db: any, goalIdRaw: unknown, kindRaw: unknown, refRaw: unknown): Promise<Doc> {
  const { goal, id } = await load(db, goalIdRaw);
  if (!goal) return { ok: false, error: 'no such goal' };
  const kind = String(kindRaw ?? '');
  if (kind !== 'task' && kind !== 'promise') return { ok: false, error: 'kind must be task or promise' };
  const ref = clip(refRaw, 60);
  const col = kind === 'task' ? tasksCol(db) : promisesCol(db);
  const row: Doc | null = await col.findOne({ _id: ref });
  if (!row) return { ok: false, error: `no such ${kind}` };
  await col.updateOne({ _id: ref }, { $set: { goalId: id } });
  const links = (Array.isArray(goal.links) ? goal.links : []).filter((l: Doc) => !(l.kind === kind && l.id === ref));
  links.push({ kind, id: ref, at: now() });
  await goalsCol(db).updateOne({ _id: id }, { $set: { links, updatedAt: now() } });
  await brainAudit(db, 'goal_link', id, `${goal.title} <- ${kind} ${ref}`);
  return { ok: true };
}

export async function goalsDue(db: any, at: Date = new Date()): Promise<Doc[]> {
  const rows: Doc[] = await goalsCol(db).find({ status: 'active' }).toArray();
  return rows.filter((g) => reviewDue(g, at)).map((g) => ({ id: g._id, title: g.title, nextReviewAt: g.nextReviewAt ?? null }));
}
