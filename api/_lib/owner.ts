import crypto from 'node:crypto';

/** Foundation only. Call solely after validating the upstream identity token/session.
 * No existing route uses this module until identity and migration gates pass. */
/** ownerId identifies a record’s ordinary user, not an administrator role.
 * Closed enrollment never grants elevated permissions or bypasses Connect/consent. */
export type OwnerContext = Readonly<{ ownerId: string; workspaceId: string; sessionId: string }>;
const issued = new WeakSet<object>();
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
export function closedEnrollmentContext(
  identity: { issuer: string; subject: string; sessionId: string },
  enrolled: ReadonlyArray<{ issuer: string; subject: string; ownerId: string; workspaceId: string }>,
): OwnerContext {
  const record = enrolled.find(x => x.issuer === identity.issuer && x.subject === identity.subject);
  if (!record || !validId(record.ownerId) || !validId(record.workspaceId) || !validId(identity.sessionId)) throw Error('access unavailable');
  const ctx = Object.freeze({ ownerId: record.ownerId, workspaceId: record.workspaceId, sessionId: identity.sessionId });
  issued.add(ctx); return ctx;
}
export function assertOwner(ctx: OwnerContext): void {
  if (!ctx || !issued.has(ctx)) throw Error('verified owner context required');
}
const logicalId = (id: string): string => {
  if (!validId(id)) throw Error('invalid resource id');
  return id;
};
export const scopedKey = (ctx: OwnerContext, id: string): string => {
  assertOwner(ctx); return JSON.stringify([ctx.ownerId, ctx.workspaceId, logicalId(id)]);
};
const COLLECTIONS = new Set(['connections', 'grants', 'events', 'cursors', 'digest_checkpoints', 'jobs', 'approvals', 'secret_handles']);
type Doc = Record<string, any>;
function dataOnly(data: Doc): Doc {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('object required');
  // Only app-built data may enter this layer. Never forward Mongo operators or ownership fields.
  for (const k of Object.keys(data)) if (k.startsWith('$') || k.includes('.') || ['_id', 'ownerId', 'workspaceId', 'resourceId'].includes(k)) throw Error('reserved field');
  return data;
}
/** Deliberately small API: no raw collection, arbitrary filters, aggregation or bulk updates. */
export function ownerStore(db: any, ctx: OwnerContext, name: string) {
  assertOwner(ctx);
  if (!COLLECTIONS.has(name)) throw Error('collection not allowed');
  const col = db.collection(`v2_${name}`);
  const base = { ownerId: ctx.ownerId, workspaceId: ctx.workspaceId };
  const where = (id: string) => ({ ...base, _id: scopedKey(ctx, id) });
  return Object.freeze({
    get: (id: string) => col.findOne(where(id)),
    list: (limit = 50) => {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Error('invalid limit');
      return col.find(base).limit(limit).toArray();
    },
    insert: (id: string, data: Doc) => col.insertOne({ ...dataOnly(data), ...where(id), resourceId: id }),
    patch: (id: string, data: Doc) => col.updateOne(where(id), { $set: dataOnly(data) }),
    /** Atomic compare-and-set: applies data only while every field in `expect` still has that value. Returns true for the one caller that won. */
    patchIf: async (id: string, expect: Doc, data: Doc) => {
      const e = dataOnly(expect);
      const r = await col.updateOne({ ...where(id), ...e }, { $set: dataOnly(data) });
      return (r?.modifiedCount ?? 0) === 1;
    },
    remove: (id: string) => col.deleteOne(where(id)),
  });
}

export interface OAuthAttempt {
  provider: string; redirectUri: string; scopes: string[]; verifierHandle: string;
}
export async function startOwnerOAuth(db: any, ctx: OwnerContext, attempt: OAuthAttempt, allowedRedirects: readonly string[], now = Date.now()): Promise<string> {
  assertOwner(ctx);
  if (!['google', 'github', 'vercel'].includes(attempt.provider)) throw Error('provider not allowed');
  const url = new URL(attempt.redirectUri);
  if (!allowedRedirects.includes(attempt.redirectUri) || url.protocol !== 'https:' || url.username || url.password || url.hash) throw Error('invalid redirect');
  if (!attempt.scopes.length || !attempt.scopes.every(x => typeof x === 'string' && x.length > 0) || !validId(attempt.verifierHandle)) throw Error('invalid attempt');
  // Caller must select redirect from server configuration, not request Host or supplied return URL.
  const state = crypto.randomBytes(32).toString('base64url');
  await db.collection('v2_oauth_attempts').insertOne({
    _id: crypto.createHash('sha256').update(state).digest('hex'),
    ownerId: ctx.ownerId, workspaceId: ctx.workspaceId, sessionId: ctx.sessionId,
    ...attempt, scopes: [...new Set(attempt.scopes)].sort(), expiresAt: new Date(now + 600_000),
  });
  return state;
}
export async function consumeOwnerOAuth(db: any, ctx: OwnerContext, state: string, provider: string, redirectUri: string, now = Date.now()): Promise<OAuthAttempt> {
  assertOwner(ctx);
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) throw Error('invalid state');
  // MongoDB v6 returns the document directly. Atomic consume prevents callback replay.
  const rec = await db.collection('v2_oauth_attempts').findOneAndDelete({
    _id: crypto.createHash('sha256').update(state).digest('hex'),
    ownerId: ctx.ownerId, workspaceId: ctx.workspaceId, sessionId: ctx.sessionId,
    provider, redirectUri, expiresAt: { $gt: new Date(now) },
  }, { includeResultMetadata: false });
  if (!rec) throw Error('invalid or expired state');
  return { provider: rec.provider, redirectUri: rec.redirectUri, scopes: rec.scopes, verifierHandle: rec.verifierHandle };
}
