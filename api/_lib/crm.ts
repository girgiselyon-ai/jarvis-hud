/** Sales CRM: contacts and deals as real records.
 *
 *  A deal carries a value only when the owner states one. A deal with no amount is shown as "no amount", never as
 *  zero, and a pipeline total counts only the deals that actually carry a number and a currency, saying how many it
 *  left out. Nothing here is estimated, guessed from an email, or written by JARVIS on its own.
 */
import crypto from 'node:crypto';
import { collection } from './data/collections.js';
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;

const contactsCol = (db: any): any => collection(db, 'crm_contacts').raw;
const dealsCol = (db: any): any => collection(db, 'crm_deals').raw;

export const STAGES = ['lead', 'qualified', 'proposal', 'won', 'lost'] as const;
export type Stage = (typeof STAGES)[number];
export const MAX_CONTACTS = 500;
export const MAX_DEALS = 500;

const now = () => new Date().toISOString();
const clip = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export async function contactAdd(db: any, b: Doc): Promise<Doc> {
  const name = clip(b?.name, 120);
  if (!name) return { ok: false, error: 'a contact needs a name' };
  const col = contactsCol(db);
  if ((await col.countDocuments({})) >= MAX_CONTACTS) return { ok: false, error: `at most ${MAX_CONTACTS} contacts` };
  const id = 'crm-c-' + crypto.randomBytes(5).toString('hex');
  const row = {
    name,
    org: clip(b?.org, 120),
    email: clip(b?.email, 160),
    phone: clip(b?.phone, 40),
    notes: clip(b?.notes, 1000),
    createdAt: now(),
  };
  await col.insertOne({ _id: id, ...row });
  await brainAudit(db, 'crm_contact_added', id, name);
  return { ok: true, id, contact: row };
}

export async function contactList(db: any): Promise<Doc> {
  const rows: Doc[] = await contactsCol(db).find({}).sort({ createdAt: -1 }).toArray();
  const deals: Doc[] = await dealsCol(db).find({}).toArray();
  return {
    contacts: rows.map((c) => ({
      id: c._id,
      name: c.name,
      org: c.org ?? '',
      email: c.email ?? '',
      phone: c.phone ?? '',
      notes: c.notes ?? '',
      createdAt: c.createdAt ?? null,
      deals: deals.filter((d) => d.contactId === c._id).map((d) => ({ id: d._id, title: d.title, stage: d.stage, amount: d.amount ?? null, currency: d.currency ?? null })),
    })),
  };
}

export async function dealAdd(db: any, b: Doc): Promise<Doc> {
  const title = clip(b?.title, 160);
  if (!title) return { ok: false, error: 'a deal needs a title' };
  const contactId = clip(b?.contactId, 60);
  if (contactId && !(await contactsCol(db).findOne({ _id: contactId }))) return { ok: false, error: 'no such contact' };
  const col = dealsCol(db);
  if ((await col.countDocuments({})) >= MAX_DEALS) return { ok: false, error: `at most ${MAX_DEALS} deals` };
  const stage = String(b?.stage ?? 'lead') as Stage;
  if (!STAGES.includes(stage)) return { ok: false, error: 'stage must be lead, qualified, proposal, won or lost' };
  const amount = num(b?.amount);
  if (b?.amount !== undefined && b?.amount !== null && b?.amount !== '' && amount === null) return { ok: false, error: 'the amount must be a number, or left empty' };
  const currency = amount === null ? '' : clip(b?.currency, 8).toUpperCase();
  if (amount !== null && !currency) return { ok: false, error: 'an amount needs its currency, or it cannot be counted' };
  const id = 'crm-d-' + crypto.randomBytes(5).toString('hex');
  const row = {
    title,
    contactId: contactId || null,
    amount,
    currency: currency || null,
    stage,
    nextStep: clip(b?.nextStep, 300),
    dueAt: b?.dueAt ? clip(b.dueAt, 40) : null,
    createdAt: now(),
    stageAt: now(),
  };
  await col.insertOne({ _id: id, ...row });
  await brainAudit(db, 'crm_deal_added', id, `${title}${amount !== null ? ` (${amount} ${currency})` : ' (no amount)'} . ${stage}`);
  return { ok: true, id, deal: row };
}

export async function dealStage(db: any, idRaw: unknown, stageRaw: unknown): Promise<Doc> {
  const id = clip(idRaw, 60);
  const row: Doc | null = await dealsCol(db).findOne({ _id: id });
  if (!row) return { ok: false, error: 'no such deal' };
  const stage = String(stageRaw ?? '') as Stage;
  if (!STAGES.includes(stage)) return { ok: false, error: 'stage must be lead, qualified, proposal, won or lost' };
  await dealsCol(db).updateOne({ _id: id }, { $set: { stage, stageAt: now() } });
  await brainAudit(db, 'crm_deal_stage', id, `${row.title}: ${row.stage ?? 'lead'} -> ${stage}`);
  return { ok: true, stage };
}

/** The pipeline total counts only deals that carry both an amount and a currency, and says what it left out. */
export function pipelineOf(deals: Doc[]): { byCurrency: Array<{ currency: string; total: number; counted: number }>; withoutAmount: number; open: number; won: number; lost: number } {
  const byCurrency = new Map<string, { currency: string; total: number; counted: number }>();
  let withoutAmount = 0;
  let open = 0;
  let won = 0;
  let lost = 0;
  for (const d of deals) {
    const stage = String(d.stage ?? 'lead');
    if (stage === 'won') won += 1;
    else if (stage === 'lost') lost += 1;
    else open += 1;
    const amount = num(d.amount);
    const currency = String(d.currency ?? '').toUpperCase();
    if (amount === null || !currency) { withoutAmount += 1; continue; }
    if (stage === 'lost') continue;
    const row = byCurrency.get(currency) ?? { currency, total: 0, counted: 0 };
    row.total += amount;
    row.counted += 1;
    byCurrency.set(currency, row);
  }
  return { byCurrency: [...byCurrency.values()].sort((a, b) => b.total - a.total), withoutAmount, open, won, lost };
}

export async function dealList(db: any): Promise<Doc> {
  const rows: Doc[] = await dealsCol(db).find({}).sort({ createdAt: -1 }).toArray();
  const contacts: Doc[] = await contactsCol(db).find({}).toArray();
  const nameOf = (id: string | null) => contacts.find((c) => c._id === id)?.name ?? '';
  return {
    deals: rows.map((d) => ({ id: d._id, title: d.title, contactId: d.contactId ?? null, contact: nameOf(d.contactId ?? null), amount: d.amount ?? null, currency: d.currency ?? null, stage: d.stage ?? 'lead', nextStep: d.nextStep ?? '', dueAt: d.dueAt ?? null, createdAt: d.createdAt ?? null })),
    pipeline: pipelineOf(rows),
  };
}
