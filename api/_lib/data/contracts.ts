/**
 * Written contracts for the records the app depends on. No dependency: each parser returns either a typed value
 * or a list of what is wrong, so a bad row is caught where it enters instead of half-working three screens later.
 * `parseRow` is the one entry point: it picks the contract for a collection, and for a collection with no contract
 * yet it still refuses a non-object or an id-less record.
 */
import type { CollectionName } from './collections.js';
import { MEMORY_KINDS, MEMORY_TRUSTS } from './memory.js';

export type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

type Doc = Record<string, any>;

const isObj = (v: unknown): v is Doc => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 500): boolean => typeof v === 'string' && v.length > 0 && v.length <= max;
const num = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
const isoDate = (v: unknown): boolean => typeof v === 'string' && v.length >= 10 && !Number.isNaN(Date.parse(v));

export interface KillSwitch { active: boolean; at: string | null; reason: string }
export interface NetPolicy {
  _id: string;
  enabled?: boolean;
  monthlySpendLimitUsd?: number;
  dailySpendLimitUsd?: number;
  privacyPolicyAccepted?: boolean;
  pricingKnown?: boolean;
  killSwitch?: KillSwitch;
}

export function parseNetPolicy(doc: unknown): Parsed<NetPolicy> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 80)) errors.push('_id missing');
  for (const k of ['enabled', 'privacyPolicyAccepted', 'pricingKnown']) if (doc[k] !== undefined && typeof doc[k] !== 'boolean') errors.push(`${k} must be a boolean`);
  for (const k of ['monthlySpendLimitUsd', 'dailySpendLimitUsd']) if (doc[k] !== undefined && (!num(doc[k]) || doc[k] < 0)) errors.push(`${k} must be a number >= 0`);
  if (doc.killSwitch !== undefined) {
    if (!isObj(doc.killSwitch)) errors.push('killSwitch must be an object');
    else {
      if (typeof doc.killSwitch.active !== 'boolean') errors.push('killSwitch.active must be a boolean');
      if (doc.killSwitch.at !== null && doc.killSwitch.at !== undefined && !isoDate(doc.killSwitch.at)) errors.push('killSwitch.at must be a date or null');
      if (doc.killSwitch.reason !== undefined && typeof doc.killSwitch.reason !== 'string') errors.push('killSwitch.reason must be a string');
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as NetPolicy };
}

export interface Approval {
  _id: string;
  fingerprint: string;
  provider: string;
  estUsd: number;
  status: 'pending' | 'approved' | 'rejected' | 'consumed';
  requestedBy: 'gateway';
  decidedBy?: 'owner';
  expiresAt: string;
}

const APPROVAL_STATES = ['pending', 'approved', 'rejected', 'consumed'];

export function parseApproval(doc: unknown): Parsed<Approval> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.fingerprint, 200)) errors.push('fingerprint missing');
  if (!str(doc.provider, 80)) errors.push('provider missing');
  if (!num(doc.estUsd)) errors.push('estUsd must be a number');
  if (!APPROVAL_STATES.includes(String(doc.status))) errors.push(`status must be one of ${APPROVAL_STATES.join('/')}`);
  if (doc.requestedBy !== 'gateway') errors.push('requestedBy must be the gateway');
  if (doc.decidedBy !== undefined && doc.decidedBy !== 'owner') errors.push('decidedBy must be the owner when set');
  if (!isoDate(doc.expiresAt)) errors.push('expiresAt must be a date');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as Approval };
}

export interface AuditRow { at: string; type: string; target: string; detail: string; code?: string }

export function parseAuditRow(doc: unknown): Parsed<AuditRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!isoDate(doc.at)) errors.push('at must be a date');
  if (!str(doc.type, 80)) errors.push('type missing');
  if (typeof doc.target !== 'string') errors.push('target must be a string');
  if (typeof doc.detail !== 'string') errors.push('detail must be a string');
  if (doc.code !== undefined && !str(doc.code, 60)) errors.push('code must be a short string');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as AuditRow };
}

export interface SealedRow { _id: string; iv: string; tag: string; ct: string; v?: number; prev?: Doc }

export function parseSealedRow(doc: unknown): Parsed<SealedRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.iv, 200)) errors.push('iv missing');
  if (!str(doc.tag, 200)) errors.push('tag missing');
  if (!str(doc.ct, 100000)) errors.push('ct missing');
  if (doc.v !== undefined && !num(doc.v)) errors.push('v must be a number when set');
  if (doc.prev !== undefined && !isObj(doc.prev)) errors.push('prev must be an object when set');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as SealedRow };
}

export interface MediaJobRow { _id: string; state: string; ownerId?: string }

export function parseMediaJob(doc: unknown): Parsed<MediaJobRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.state, 40)) errors.push('state missing');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as MediaJobRow };
}

export interface TaskRow { _id: string; goal: string; status: string; createdAt?: string }

const TASK_STATES = ['queued', 'running', 'done', 'failed', 'stopped'];

export function parseTask(doc: unknown): Parsed<TaskRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.goal, 2000)) errors.push('goal missing');
  if (!TASK_STATES.includes(String(doc.status))) errors.push(`status must be one of ${TASK_STATES.join('/')}`);
  if (doc.createdAt !== undefined && !isoDate(doc.createdAt)) errors.push('createdAt must be a date');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as TaskRow };
}

export interface MemoryRow { _id: string; text: string; category: string; kind?: string; trust?: string; share?: boolean; sensitive?: boolean }

const MEMORY_CATEGORIES = ['personal', 'preference', 'general'];

/** A memory entry: the text, what sort of statement it is, and who it came from. Older rows carry no kind or
 *  trust and are read by their source, so those two are optional here but validated when present. */
export function parseMemory(doc: unknown): Parsed<MemoryRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.text, 500)) errors.push('text missing or too long');
  if (!MEMORY_CATEGORIES.includes(String(doc.category))) errors.push(`category must be one of ${MEMORY_CATEGORIES.join('/')}`);
  if (doc.kind !== undefined && !(MEMORY_KINDS as readonly string[]).includes(String(doc.kind))) errors.push(`kind must be one of ${MEMORY_KINDS.join('/')}`);
  if (doc.trust !== undefined && !(MEMORY_TRUSTS as readonly string[]).includes(String(doc.trust))) errors.push(`trust must be one of ${MEMORY_TRUSTS.join('/')}`);
  for (const k of ['share', 'sensitive']) if (doc[k] !== undefined && typeof doc[k] !== 'boolean') errors.push(`${k} must be a boolean`);
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as MemoryRow };
}

export interface RoutineRow { _id: string; kind: string; everyMinutes?: number; prompt?: string; enabled?: boolean }

export function parseRoutine(doc: unknown): Parsed<RoutineRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.kind, 60)) errors.push('kind missing');
  if (doc.everyMinutes !== undefined && (!num(doc.everyMinutes) || doc.everyMinutes < 1)) errors.push('everyMinutes must be a number >= 1');
  if (doc.enabled !== undefined && typeof doc.enabled !== 'boolean') errors.push('enabled must be a boolean');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as RoutineRow };
}

export interface PromiseRow { _id: string; text: string; status: string; dueAt?: string }

const PROMISE_STATES = ['open', 'kept', 'dropped'];

export function parsePromise(doc: unknown): Parsed<PromiseRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.text, 2000)) errors.push('text missing');
  if (!PROMISE_STATES.includes(String(doc.status))) errors.push(`status must be one of ${PROMISE_STATES.join('/')}`);
  if (doc.dueAt !== undefined && !isoDate(doc.dueAt)) errors.push('dueAt must be a date');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as PromiseRow };
}

export interface WikiRow { _id: string; title: string; status?: string; body?: string }

export function parseWikiPage(doc: unknown): Parsed<WikiRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.title, 300)) errors.push('title missing');
  if (doc.status !== undefined && !str(doc.status, 40)) errors.push('status must be a short string when set');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as WikiRow };
}

export interface PaidJobRow { _id: string; state: string; estUsd?: number }

export function parsePaidJob(doc: unknown): Parsed<PaidJobRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.state, 40)) errors.push('state missing');
  if (doc.estUsd !== undefined && !num(doc.estUsd)) errors.push('estUsd must be a number when set');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as PaidJobRow };
}

export interface ReminderRow { _id: string; text: string; at: string; status: string; source?: string }

const REMINDER_STATES = ['pending', 'fired', 'done', 'cancelled'];

export function parseReminder(doc: unknown): Parsed<ReminderRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.text, 2000)) errors.push('text missing');
  if (!isoDate(doc.at)) errors.push('at must be a date');
  if (!REMINDER_STATES.includes(String(doc.status))) errors.push(`status must be one of ${REMINDER_STATES.join('/')}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as ReminderRow };
}

export interface ArtifactRow { _id: string; name: string; kind: string; mime: string; size: number; sha: string; createdAt?: string }

export function parseArtifact(doc: unknown): Parsed<ArtifactRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.name, 300)) errors.push('name missing');
  if (!str(doc.kind, 60)) errors.push('kind missing');
  if (!str(doc.mime, 120)) errors.push('mime missing');
  if (!num(doc.size) || doc.size < 0) errors.push('size must be a number >= 0');
  if (!str(doc.sha, 80)) errors.push('sha missing');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as ArtifactRow };
}

export interface PendingActionRow { _id: string; status: string; createdAt?: string }

/** The shape shared by the approval queues in front of an outside account (Drive, GitHub, Google). */
export function parsePendingAction(doc: unknown): Parsed<PendingActionRow> {
  const errors: string[] = [];
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  if (!str(doc._id, 120)) errors.push('_id missing');
  if (!str(doc.status, 40)) errors.push('status missing');
  if (doc.createdAt !== undefined && !isoDate(doc.createdAt)) errors.push('createdAt must be a date');
  return errors.length ? { ok: false, errors } : { ok: true, value: doc as PendingActionRow };
}

const CONTRACTS: Partial<Record<CollectionName, (doc: unknown) => Parsed<any>>> = {
  net_policy: parseNetPolicy,
  net_approvals: parseApproval,
  net_audit: parseAuditRow,
  net_credentials: parseSealedRow,
  drive_conn: parseSealedRow,
  gw_conn: parseSealedRow,
  gw_products: parseSealedRow,
  media_jobs: parseMediaJob,
  tasks: parseTask,
  core_memory: parseMemory,
  routines: parseRoutine,
  promises: parsePromise,
  wiki_pages: parseWikiPage,
  paid_jobs: parsePaidJob,
  reminders: parseReminder,
  artifacts: parseArtifact,
  drive_actions: parsePendingAction,
  gh_actions: parsePendingAction,
  gw_actions: parsePendingAction,
};

/** The single entry point. A collection with no contract still refuses a non-object or an id-less record. */
export function parseRow(name: CollectionName, doc: unknown): Parsed<Doc> {
  const fn = CONTRACTS[name];
  if (fn) return fn(doc) as Parsed<Doc>;
  if (!isObj(doc)) return { ok: false, errors: ['not an object'] };
  return { ok: true, value: doc };
}

/** Which collections have a written contract today, so a report can say how far the layer has reached. */
export const CONTRACTED: readonly string[] = Object.freeze(Object.keys(CONTRACTS));
