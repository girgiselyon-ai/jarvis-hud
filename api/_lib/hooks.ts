/**
 * Inbound event hooks (phase 3): a signed webhook becomes a recorded event, and a failure becomes a
 * dead-letter row and an incident - never a silent drop and never an automatic spend.
 *
 * The signature is the only thing that makes a delivery trusted: no valid HMAC means the event is recorded
 * as rejected, the incident is opened, and nothing downstream runs. A delivery that is accepted is stored
 * whole (the payload is data, never instructions) and dispatched to one small, named action.
 */
import crypto from 'node:crypto';
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;

export const HOOK_EVENTS = ['ping', 'push', 'pull_request'] as const;

/** The HMAC GitHub sends in X-Hub-Signature-256, checked in constant time. */
export function verifyGithubSignature(raw: string, header: string | undefined, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(String(raw ?? ''), 'utf8').digest('hex')}`;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(header), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** The secret is set by the owner in the deployment env, never read from the database and never printed. */
export const hookSecret = (): string => String(process.env.GITHUB_WEBHOOK_SECRET ?? '');

const clean = (v: unknown, n: number): string => String(v ?? '').slice(0, n);

/** One row per delivery: accepted, rejected or dead. The payload is kept as data for the audit trail. */
export async function recordHook(
  db: any,
  e: { source: string; event: string; delivery: string; state: 'accepted' | 'rejected' | 'dead'; reason?: string; action?: string; payload?: unknown },
): Promise<string> {
  const at = new Date().toISOString();
  const id = `hook-${crypto.randomUUID().slice(0, 12)}`;
  await db.collection('hook_events').insertOne({
    _id: id,
    source: clean(e.source, 40),
    event: clean(e.event, 60),
    delivery: clean(e.delivery, 80),
    state: e.state,
    reason: clean(e.reason, 300),
    action: clean(e.action ?? '', 80),
    payload: e.payload === undefined ? null : e.payload,
    at,
    day: at.slice(0, 10),
  });
  return id;
}

/** A failed delivery is never retried blindly: it goes to the dead-letter list with its reason, and the
 *  owner decides. That is the whole difference between a queue and a black hole. */
export const deadLetter = (db: any, e: { source: string; event: string; delivery: string; reason: string; payload?: unknown }) =>
  recordHook(db, { ...e, state: 'dead' });

export interface Incident { kind: string; severity: 'low' | 'medium' | 'high'; summary: string; diagnosis: string }

/** One open incident per kind: a repeat bumps the count and refreshes the last sighting instead of piling up
 *  identical rows. Closing it is the owner's act, and it says who closed it. */
export async function openIncident(db: any, i: Incident): Promise<{ id: string; created: boolean; count: number }> {
  const at = new Date().toISOString();
  const kind = clean(i.kind, 60);
  const existing: Doc | null = await db.collection('incidents').findOne({ kind, status: 'open' });
  if (existing) {
    // Written as an explicit next value, not an increment: the same repeat must give the same count on every store.
    const next = Number(existing.count ?? 1) + 1;
    await db.collection('incidents').updateOne({ _id: existing._id }, { $set: { lastAt: at, summary: clean(i.summary, 300), diagnosis: clean(i.diagnosis, 600), severity: i.severity, count: next } });
    return { id: String(existing._id), created: false, count: next };
  }
  const id = `inc-${crypto.randomUUID().slice(0, 12)}`;
  await db.collection('incidents').insertOne({ _id: id, kind, severity: i.severity, summary: clean(i.summary, 300), diagnosis: clean(i.diagnosis, 600), status: 'open', count: 1, at, lastAt: at, closedAt: null, closedBy: null, note: '' });
  await brainAudit(db, 'incident_opened', id, `${kind}: ${clean(i.summary, 160)}`);
  return { id, created: true, count: 1 };
}

export async function closeIncident(db: any, id: string, note: string, by: string): Promise<{ ok: boolean; error?: string }> {
  const row: Doc | null = await db.collection('incidents').findOne({ _id: String(id ?? '') });
  if (!row) return { ok: false, error: 'not found' };
  if (row.status !== 'open') return { ok: false, error: 'already closed' };
  const at = new Date().toISOString();
  await db.collection('incidents').updateOne({ _id: row._id }, { $set: { status: 'closed', closedAt: at, closedBy: clean(by, 40), note: clean(note, 300) } });
  await brainAudit(db, 'incident_closed', String(row._id), clean(note, 160));
  return { ok: true };
}

export async function listHooks(db: any, limit = 40): Promise<Doc[]> {
  const rows: Doc[] = await db.collection('hook_events').find({}).sort({ at: -1 }).limit(Math.min(Math.max(Number(limit) || 40, 1), 200)).toArray();
  return rows.map((r) => ({ id: r._id, source: r.source, event: r.event, delivery: r.delivery, state: r.state, reason: r.reason ?? '', action: r.action ?? '', at: r.at }));
}

export async function listIncidents(db: any, openOnly = false): Promise<Doc[]> {
  const q = openOnly ? { status: 'open' } : {};
  const rows: Doc[] = await db.collection('incidents').find(q).sort({ lastAt: -1 }).limit(100).toArray();
  return rows.map((r) => ({ id: r._id, kind: r.kind, severity: r.severity, summary: r.summary, diagnosis: r.diagnosis, status: r.status, count: r.count ?? 1, at: r.at, lastAt: r.lastAt, closedAt: r.closedAt ?? null, note: r.note ?? '' }));
}

/** What an accepted delivery does. Small, named and audited: a ping answers, a push or a pull request becomes a
 *  notice in the audit trail. Nothing here spends money and nothing starts a paid run on its own. */
export async function dispatchHook(db: any, row: { event: string; payload?: any }): Promise<string> {
  const ev = clean(row.event, 60);
  const p: Doc = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Doc;
  if (ev === 'ping') return 'pong';
  if (ev === 'push') {
    const repo = clean(p.repository?.full_name, 80);
    const branch = clean(String(p.ref ?? '').replace('refs/heads/', ''), 80);
    const commits = Array.isArray(p.commits) ? p.commits.length : 0;
    await brainAudit(db, 'hook_received', repo || 'push', `push to ${branch || 'unknown'} with ${commits} commit(s)`);
    return 'notified: push';
  }
  if (ev === 'pull_request') {
    const repo = clean(p.repository?.full_name, 80);
    const action = clean(p.action, 30);
    const num = Number(p.pull_request?.number ?? p.number ?? 0);
    await brainAudit(db, 'hook_received', repo || 'pull_request', `pull request #${num} ${action}`);
    return `notified: pull_request ${action}`;
  }
  await brainAudit(db, 'hook_ignored', ev || 'unknown', 'no action is wired for this event');
  return 'ignored';
}
