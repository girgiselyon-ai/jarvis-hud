/** One-off scheduled reminders: "remind me to X at T". Elyon or JARVIS (his words) adds one,
 *  the cron door fires it when due, the bell shows it until dismissed. No push-when-closed yet:
 *  that needs the web-push keys step, which Elyon sets up himself (VAPID), parked with the design. */
type Doc = Record<string, any>;
import { brainAudit } from './brain.js';

const now = () => new Date().toISOString();

export async function addReminder(db: any, textRaw: unknown, atRaw: unknown, source: 'user' | 'model'): Promise<Doc> {
  const text = String(textRaw ?? '').trim().slice(0, 300);
  if (text.length < 2) return { ok: false, error: 'reminder text is empty' };
  const at = new Date(String(atRaw ?? ''));
  if (Number.isNaN(at.getTime())) return { ok: false, error: 'reminder time is not a real date/time' };
  if (at.getTime() < Date.now() - 60_000) return { ok: false, error: 'reminder time is in the past' };
  const id = `rem_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await db.collection('reminders').insertOne({ _id: id, text, at: at.toISOString(), status: 'pending', source, createdAt: now(), firedAt: null });
  await brainAudit(db, 'reminder_added', source, `${text.slice(0, 60)} at ${at.toISOString()}`);
  return { ok: true, id, at: at.toISOString() };
}

export async function listReminders(db: any): Promise<Doc> {
  const rows: Doc[] = await db.collection('reminders').find({ status: { $in: ['pending', 'fired'] } }).sort({ at: 1 }).limit(50).toArray();
  const t = Date.now();
  return {
    ok: true,
    due: rows.filter((r) => r.status === 'fired' || new Date(r.at).getTime() <= t).map(view),
    upcoming: rows.filter((r) => r.status === 'pending' && new Date(r.at).getTime() > t).map(view),
  };
}

const view = (r: Doc): Doc => ({ id: String(r._id), text: r.text, at: r.at, status: r.status, source: r.source, firedAt: r.firedAt ?? null });

export async function dismissReminder(db: any, idRaw: unknown): Promise<Doc> {
  const id = String(idRaw ?? '');
  const r = await db.collection('reminders').updateOne({ _id: id, status: { $in: ['pending', 'fired'] } }, { $set: { status: 'dismissed', dismissedAt: now() } });
  if (!r.modifiedCount) return { ok: false, error: 'reminder not found or already done' };
  await brainAudit(db, 'reminder_dismissed', 'user', id);
  return { ok: true };
}

/** Cron door: mark every due pending reminder as fired so the bell picks it up. One notice per reminder. */
export async function fireDueReminders(db: any, at = new Date()): Promise<{ fired: number }> {
  const due: Doc[] = await db.collection('reminders').find({ status: 'pending', at: { $lte: at.toISOString() } }).limit(20).toArray();
  for (const r of due) {
    await db.collection('reminders').updateOne({ _id: r._id, status: 'pending' }, { $set: { status: 'fired', firedAt: at.toISOString() } });
    await brainAudit(db, 'reminder_due', 'reminder', String(r.text ?? '').slice(0, 80));
  }
  return { fired: due.length };
}

/** The reminder a request names: by id, or by one snippet of its text. Several hits are reported, never guessed. */
export async function findReminder(db: any, matchRaw: unknown): Promise<{ row: Doc | null; many: Doc[] }> {
  const match = String(matchRaw ?? '').trim().toLowerCase();
  if (!match) return { row: null, many: [] };
  const rows: Doc[] = await db.collection('reminders').find({ status: { $in: ['pending', 'fired'] } }).sort({ at: 1 }).limit(50).toArray();
  const byId = rows.find((r) => String(r._id) === match);
  if (byId) return { row: byId, many: [byId] };
  const hits = rows.filter((r) => String(r.text ?? '').toLowerCase().includes(match));
  return { row: hits.length === 1 ? hits[0] : null, many: hits };
}

/** Change a reminder's text or its time. Inside JARVIS, so no card: R1 runs free. Audited. */
export async function editReminder(db: any, idRaw: unknown, patch: { text?: unknown; at?: unknown }): Promise<Doc> {
  const id = String(idRaw ?? '');
  const cur: Doc | null = await db.collection('reminders').findOne({ _id: id, status: { $in: ['pending', 'fired'] } });
  if (!cur) return { ok: false, error: 'reminder not found or already done' };
  const set: Doc = {};
  if (patch.text !== undefined) {
    const text = String(patch.text).trim().slice(0, 300);
    if (text.length < 2) return { ok: false, error: 'reminder text is empty' };
    set.text = text;
  }
  if (patch.at !== undefined) {
    const at = new Date(String(patch.at));
    if (Number.isNaN(at.getTime())) return { ok: false, error: 'reminder time is not a real date/time' };
    if (at.getTime() < Date.now() - 60_000) return { ok: false, error: 'reminder time is in the past' };
    set.at = at.toISOString();
  }
  if (!Object.keys(set).length) return { ok: false, error: 'nothing to change: give a new text or a new time' };
  // A changed time puts a fired reminder back in the queue; a text change alone leaves the state as it was.
  if (set.at) {
    set.status = 'pending';
    set.firedAt = null;
  }
  await db.collection('reminders').updateOne({ _id: id }, { $set: set });
  await brainAudit(db, 'reminder_edited', 'user', `${id}: ${Object.keys(set).filter((k) => k !== 'status' && k !== 'firedAt').join('+')}`);
  return { ok: true, id, text: set.text ?? cur.text, at: set.at ?? cur.at };
}

/** Cancel a reminder. Nothing outside JARVIS changes, so no card: the row is kept as cancelled, never deleted. */
export async function cancelReminder(db: any, idRaw: unknown): Promise<Doc> {
  const id = String(idRaw ?? '');
  const r = await db.collection('reminders').updateOne({ _id: id, status: { $in: ['pending', 'fired'] } }, { $set: { status: 'cancelled', cancelledAt: now() } });
  if (!r.modifiedCount) return { ok: false, error: 'reminder not found or already done' };
  await brainAudit(db, 'reminder_cancelled', 'user', id);
  return { ok: true, id };
}
