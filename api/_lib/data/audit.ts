/** The audit trail, written and read through the data layer. An audit line is a fact about what JARVIS did, so a
 *  write never throws (a broken store must not break a call) and the shape is checked against its contract. */
import { collection } from './collections.js';
import { parseAuditRow } from './contracts.js';

type Doc = Record<string, any>;

const warned = new Set<string>();

export interface AuditInput {
  type: string;
  target: string;
  detail?: string;
  code?: string;
  at?: string;
}

/** Write one line. Detail is capped so a huge message cannot bloat the trail; nothing else is invented. */
export async function writeAudit(db: any, input: AuditInput, now: number = Date.now()): Promise<void> {
  const row: Doc = {
    at: input.at ?? new Date(now).toISOString(),
    type: String(input.type).slice(0, 80),
    target: String(input.target ?? ''),
    detail: String(input.detail ?? '').slice(0, 160),
    ...(input.code ? { code: String(input.code).slice(0, 60) } : {}),
  };
  const parsed = parseAuditRow(row);
  if (!parsed.ok) {
    const sig = `${row.type}:${parsed.errors.join('|')}`;
    if (!warned.has(sig) && warned.size < 50) warned.add(sig);
  }
  try {
    await collection(db, 'net_audit').raw.insertOne(row);
  } catch {
    /* the audit must never break the thing it is recording */
  }
}

/** Newest first, as the panel shows it. Rows are returned as stored; the panel decides how to show them. */
export async function readRecentAudit(db: any, limit = 200): Promise<Doc[]> {
  const rows = (await collection(db, 'net_audit').raw.find({}).sort({ at: -1 }).limit(Math.min(5000, Math.max(1, limit))).toArray()) as Doc[];
  return rows;
}
