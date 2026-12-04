/** Approvals, through the one registry and the written contract. An approval is the owner's decision on one
 *  exact request: it is created by the gateway, decided only by the owner, and consumed once. */
import crypto from 'node:crypto';
import { collection } from './collections.js';
import { parseApproval } from './contracts.js';

type Doc = Record<string, any>;

const warned = new Set<string>();

async function warnOnce(db: any, id: string, errors: string[]): Promise<void> {
  const sig = `${id}:${errors.join('|')}`;
  if (warned.has(sig) || warned.size > 50) return;
  warned.add(sig);
  try {
    await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'approval_contract', target: id, detail: errors.join('; ').slice(0, 160) });
  } catch {
    /* the audit must never break an approval */
  }
}

/** Read one approval. A row that fails its contract is still returned and the problem is written down. */
export async function readApproval(db: any, id: string): Promise<Doc | null> {
  const doc = (await collection(db, 'net_approvals').raw.findOne({ _id: String(id) })) as Doc | null;
  if (!doc) return null;
  const parsed = parseApproval(doc);
  if (!parsed.ok) await warnOnce(db, String(id), parsed.errors);
  return doc;
}

export interface NewApproval { fingerprint: string; provider: string; model: string; sensitivity: string; estUsd: number; ttlMs?: number }

/** Create the pending approval the owner decides on. Returns the id. */
export async function createPendingApproval(db: any, a: NewApproval, now: number = Date.now()): Promise<string> {
  const id = crypto.randomUUID();
  const row = {
    _id: id,
    fingerprint: a.fingerprint,
    provider: a.provider,
    model: a.model,
    sensitivity: a.sensitivity,
    estUsd: a.estUsd,
    status: 'pending',
    requestedBy: 'gateway',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + (a.ttlMs ?? 10 * 60000)).toISOString(),
  };
  const parsed = parseApproval(row);
  if (!parsed.ok) await warnOnce(db, id, parsed.errors);
  await collection(db, 'net_approvals').raw.insertOne(row);
  return id;
}

/** Claim an approved record for one call. Atomic: only the first caller gets true, so an approval is used once. */
export async function claimApproval(db: any, id: string, now: number = Date.now()): Promise<boolean> {
  const r = await collection(db, 'net_approvals').raw.updateOne({ _id: String(id), status: 'approved' }, { $set: { status: 'consumed', consumedAt: new Date(now).toISOString(), consumedBy: 'gateway' } });
  return !!r?.modifiedCount;
}

/** Record a decision, and who made it. The record keeps the truth: a decision by anything other than the owner
 *  is written as such, so the gateway can refuse to treat it as an approval. */
export async function decideApprovalRecord(db: any, id: string, approve: boolean, by: string = 'owner', now: number = Date.now()): Promise<void> {
  await collection(db, 'net_approvals').raw.updateOne({ _id: String(id) }, { $set: { status: approve ? 'approved' : 'rejected', decidedAt: new Date(now).toISOString(), decidedBy: by } });
}
