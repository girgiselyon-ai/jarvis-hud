import crypto from 'node:crypto';
import { dlp } from './gateway.js';
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;

/** Stage 12: open-promise tracking. Everything agreed but not done stays open and tracked until it
 *  is closed, and it re-surfaces when its moment comes: a due promise fires one notice through the
 *  same scheduler door that fires reminders (no new cron), and the open list is one click away in
 *  TASKS. The user adds his own promises directly; JARVIS can only PROPOSE a promise it made or
 *  heard, and each proposal waits for approval, edit or rejection. Closing is his click alone:
 *  kept or dropped, both audited. */
export const MAX_OPEN = 50;
export const MAX_PENDING = 10;
const MAX_TEXT = 300;
const CLOSED_SHOWN = 10;

const now = () => new Date().toISOString();
const clean = (v: unknown, n: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function validate(b: Doc): { ok: true; text: string; who: string; dueAt: string | null } | { ok: false; error: string } {
  const text = clean(b.text, MAX_TEXT + 1);
  if (text.length < 4) return { ok: false, error: 'a promise needs 4+ characters' };
  if (text.length > MAX_TEXT) return { ok: false, error: `max ${MAX_TEXT} characters` };
  const f = dlp(text);
  if (!f.clean) return { ok: false, error: `not saved: it looks like a secret (${f.findings.join(', ')})` };
  const who = String(b.who) === 'user' ? 'user' : 'jarvis';
  let dueAt: string | null = null;
  if (b.dueAt !== undefined && b.dueAt !== null && String(b.dueAt).trim()) {
    const d = new Date(String(b.dueAt));
    if (Number.isNaN(d.getTime())) return { ok: false, error: 'the due time is not a real date/time' };
    dueAt = d.toISOString();
  }
  return { ok: true, text, who, dueAt };
}

const view = (x: Doc): Doc => ({ id: x._id, text: x.text, who: x.who, dueAt: x.dueAt ?? null, status: x.status, createdAt: x.createdAt, closedAt: x.closedAt ?? null, outcome: x.outcome ?? null, nudged: !!x.nudgedAt, source: x.source ?? 'user', evidence: x.evidence ?? '' });

export async function promiseList(db: any): Promise<Doc> {
  const all: Doc[] = await db.collection('promises').find({}).toArray();
  const t = Date.now();
  const open = all.filter((x) => x.status === 'open').sort((a, b) => {
    const ad = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    const bd = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    const ao = ad <= t ? 0 : 1;
    const bo = bd <= t ? 0 : 1;
    return ao - bo || ad - bd || String(a.createdAt).localeCompare(String(b.createdAt));
  });
  const proposed = all.filter((x) => x.status === 'proposed').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const closed = all.filter((x) => x.status === 'closed').sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt))).slice(0, CLOSED_SHOWN);
  return { ok: true, open: open.map(view), proposed: proposed.map(view), closed: closed.map(view), now: now() };
}

/** The user records a promise directly (his own words, saved at once, audited). */
export async function promiseAdd(db: any, b: Doc): Promise<Doc> {
  const v = validate(b);
  if (!v.ok) return v;
  const col = db.collection('promises');
  if ((await col.countDocuments({ status: 'open' })) >= MAX_OPEN) return { ok: false, error: `${MAX_OPEN} open promises is the cap. Close something first.` };
  const id = 'prm-' + crypto.randomBytes(6).toString('hex');
  await col.insertOne({ _id: id, text: v.text, who: v.who, dueAt: v.dueAt, status: 'open', source: 'user', createdAt: now() });
  await brainAudit(db, 'promise_added', id, `${v.who}: ${v.text.slice(0, 60)}`);
  return { ok: true, id };
}

/** JARVIS proposes a promise it made or heard. Nothing is tracked until the user approves. */
export async function promisePropose(db: any, b: Doc, evidenceRaw?: unknown): Promise<Doc> {
  const v = validate(b);
  if (!v.ok) return v;
  const col = db.collection('promises');
  if ((await col.countDocuments({ status: 'proposed' })) >= MAX_PENDING) return { ok: false, error: 'too many promise proposals waiting, decide on some first' };
  const id = 'prm-' + crypto.randomBytes(6).toString('hex');
  await col.insertOne({ _id: id, text: v.text, who: v.who, dueAt: v.dueAt, status: 'proposed', source: 'model', evidence: clean(evidenceRaw, 200), createdAt: now() });
  await brainAudit(db, 'promise_proposed', id, `${v.who}: ${v.text.slice(0, 60)}`);
  return { ok: true, id };
}

export async function promiseDecide(db: any, idRaw: unknown, approve: boolean, editedText?: string): Promise<Doc> {
  const id = String(idRaw ?? '');
  const col = db.collection('promises');
  const p: Doc | null = await col.findOne({ _id: id });
  if (!p || p.status !== 'proposed') return { ok: false, error: 'proposal is not waiting' };
  if (!approve) {
    await col.updateOne({ _id: id }, { $set: { status: 'closed', outcome: 'rejected', closedAt: now() } });
    await brainAudit(db, 'promise_rejected', id, p.who);
    return { ok: true };
  }
  const v = validate(editedText && editedText.trim() ? { ...p, text: editedText } : p);
  if (!v.ok) return v;
  if ((await col.countDocuments({ status: 'open' })) >= MAX_OPEN) return { ok: false, error: `${MAX_OPEN} open promises is the cap. Close something first.` };
  await col.updateOne({ _id: id }, { $set: { status: 'open', text: v.text, who: v.who, dueAt: v.dueAt, decidedAt: now() } });
  await brainAudit(db, 'promise_approved', id, `${v.who}: ${v.text.slice(0, 60)}`);
  return { ok: true };
}

/** Close an open promise: kept or dropped. The user's click, audited. */
export async function promiseClose(db: any, idRaw: unknown, outcomeRaw: unknown): Promise<Doc> {
  const id = String(idRaw ?? '');
  const outcome = String(outcomeRaw) === 'dropped' ? 'dropped' : 'kept';
  const r = await db.collection('promises').updateOne({ _id: id, status: 'open' }, { $set: { status: 'closed', outcome, closedAt: now() } });
  if (!r.modifiedCount) return { ok: false, error: 'promise not found or already closed' };
  await brainAudit(db, 'promise_closed', id, outcome);
  return { ok: true, outcome };
}

/** Scheduler door: a promise whose moment came fires ONE notice (nudgedAt marks it), like reminders. */
export async function fireDuePromises(db: any, at = new Date()): Promise<{ fired: number }> {
  const open: Doc[] = await db.collection('promises').find({ status: 'open', dueAt: { $lte: at.toISOString() } }).limit(50).toArray();
  const due = open.filter((p) => !p.nudgedAt).slice(0, 20);
  for (const p of due) {
    await db.collection('promises').updateOne({ _id: p._id }, { $set: { nudgedAt: at.toISOString() } });
    await brainAudit(db, 'promise_due', 'promise', `${p.who === 'user' ? 'he' : 'JARVIS'}: ${String(p.text ?? '').slice(0, 80)}`);
  }
  return { fired: due.length };
}

/** The open promise a request names: by id, or by one snippet of its text. Several hits are reported, never guessed. */
export async function findPromise(db: any, matchRaw: unknown): Promise<{ row: Doc | null; many: Doc[] }> {
  const match = String(matchRaw ?? '').trim().toLowerCase();
  if (!match) return { row: null, many: [] };
  const rows: Doc[] = await db.collection('promises').find({ status: 'open' }).sort({ at: -1 }).limit(50).toArray();
  const byId = rows.find((r) => String(r._id) === match);
  if (byId) return { row: byId, many: [byId] };
  const hits = rows.filter((r) => String(r.text ?? '').toLowerCase().includes(match));
  return { row: hits.length === 1 ? hits[0] : null, many: hits };
}

/** Change an open promise's text or its due moment. Inside JARVIS, so no card: R1 runs free. Audited. */
export async function promiseEdit(db: any, idRaw: unknown, patch: { text?: unknown; dueAt?: unknown }): Promise<Doc> {
  const id = String(idRaw ?? '');
  const cur: Doc | null = await db.collection('promises').findOne({ _id: id, status: 'open' });
  if (!cur) return { ok: false, error: 'promise not found or already closed' };
  const set: Doc = {};
  if (patch.text !== undefined) {
    const text = String(patch.text).trim().slice(0, 300);
    if (text.length < 2) return { ok: false, error: 'promise text is empty' };
    set.text = text;
  }
  if (patch.dueAt !== undefined) {
    const at = new Date(String(patch.dueAt));
    if (Number.isNaN(at.getTime())) return { ok: false, error: 'due date is not a real date/time' };
    set.dueAt = at.toISOString();
    set.nudgedAt = null;
  }
  if (!Object.keys(set).length) return { ok: false, error: 'nothing to change: give a new text or a new due date' };
  await db.collection('promises').updateOne({ _id: id }, { $set: set });
  await brainAudit(db, 'promise_edited', 'user', `${id}: ${Object.keys(set).filter((k) => k !== 'nudgedAt').join('+')}`);
  return { ok: true, id, text: set.text ?? cur.text, dueAt: set.dueAt ?? cur.dueAt ?? null };
}

/** Cancel an open promise: closed with the outcome "dropped", which is what the list already shows. Audited. */
export async function promiseCancel(db: any, idRaw: unknown): Promise<Doc> {
  const id = String(idRaw ?? '');
  const r = await db.collection('promises').updateOne({ _id: id, status: 'open' }, { $set: { status: 'closed', outcome: 'dropped', closedAt: now() } });
  if (!r.modifiedCount) return { ok: false, error: 'promise not found or already closed' };
  await brainAudit(db, 'promise_cancelled', 'user', id);
  return { ok: true, id };
}
