import { brainAudit } from './brain.js';
const TZ = 'Africa/Cairo';

type Doc = Record<string, any>;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export const localDay = (d: Date): string => dayFmt.format(d);
export const localHm = (d: Date): string => { const s = hmFmt.format(d); return s.startsWith('24') ? '00' + s.slice(2) : s; };

export async function saveDigest(db: any, b: Doc): Promise<Doc> {
  if (!HM.test(String(b.at))) return { ok: false, error: 'time must be HH:MM' };
  const doc = { enabled: b.enabled === true, at: String(b.at) };
  await db.collection('net_policy').updateOne({ _id: 'digest' }, { $set: doc }, { upsert: true });
  await brainAudit(db, 'digest_saved', '-', `${doc.enabled ? 'on' : 'off'} at ${doc.at}`);
  return { ok: true };
}

/** Deterministic morning summary of the last 24 hours. No model call, so no cost and nothing leaves the store. */
export async function buildDigest(db: any, now: Date): Promise<Doc> {
  const since = new Date(now.getTime() - 24 * 3600000).toISOString();
  const [tasks, runs, routines, audit]: Doc[][] = await Promise.all(['tasks', 'runs', 'routines', 'net_audit'].map((n) => db.collection(n).find({}).toArray()));
  const t = tasks.filter((x) => (x.updatedAt ?? '') >= since);
  const r = runs.filter((x) => (x.updatedAt ?? '') >= since);
  const rr = routines.filter((x) => x.lastRunAt && x.lastRunAt >= since);
  const fails = audit.filter((a) => (a.at ?? '') >= since && /fail|blocked|denied|rate/i.test(String(a.type)));
  const lines: string[] = [];
  lines.push(`Last 24 hours: ${t.length} task(s), ${r.length} runner job(s), ${rr.length} routine run(s), ${fails.length} problem event(s).`);
  for (const x of rr.slice(0, 8)) lines.push(`Routine "${clip(x.name, 50)}" ran at ${clip(x.lastRunAt, 16)}.`);
  for (const x of t.slice(0, 8)) lines.push(`Task [${x.status}] ${clip(x.goal, 90)}${x.outcome ? ` (outcome: ${x.outcome})` : ''}`);
  for (const x of r.slice(0, 8)) lines.push(`Job [${x.status}] ${clip(x.title || x.goal, 90)}${x.error ? ` (${clip(x.error, 80)})` : ''}${x.report ? ` Result: ${clip(x.report, 220)}` : ''}`);
  const waiting = tasks.filter((x) => ['paused', 'queued', 'running'].includes(x.status)).length;
  if (waiting) lines.push(`Still open: ${waiting} task(s).`);
  if (fails.length) lines.push(`Problems: ${[...new Set(fails.map((a) => clip(a.type, 40)))].slice(0, 6).join(', ')}.`);
  if (t.length + r.length + rr.length === 0) lines.push('Nothing ran overnight.');
  return { text: lines.join('\n'), counts: { tasks: t.length, runs: r.length, routines: rr.length, problems: fails.length } };
}

/** Called from the routines tick. Creates at most one digest per local day, after the chosen time. */
export async function maybeDigest(db: any, now = new Date()): Promise<boolean> {
  const p: Doc | null = await db.collection('net_policy').findOne({ _id: 'digest' });
  if (!p?.enabled || !HM.test(String(p.at))) return false;
  if (localHm(now) < p.at) return false;
  const day = localDay(now);
  const col = db.collection('digests');
  if (await col.findOne({ _id: day })) return false;
  const d = await buildDigest(db, now);
  await col.insertOne({ _id: day, at: now.toISOString(), ...d });
  const old: Doc[] = await col.find({}).sort({ at: -1 }).skip(14).toArray();
  for (const o of old) await col.deleteOne({ _id: o._id });
  await brainAudit(db, 'digest_made', '-', day);
  return true;
}

export async function listDigests(db: any): Promise<Doc> {
  const p: Doc | null = await db.collection('net_policy').findOne({ _id: 'digest' });
  const rows: Doc[] = await db.collection('digests').find({}).sort({ at: -1 }).limit(7).toArray();
  return { digest: { enabled: p?.enabled === true, at: p?.at ?? '07:30' }, digests: rows.map((x) => ({ day: x._id, at: x.at, text: x.text, counts: x.counts })) };
}
