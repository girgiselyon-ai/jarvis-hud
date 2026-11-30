// Asking for a permission: JARVIS says exactly what it needs, on which account, and why, and how to grant it.
// Approval is bound to one exact plan: the plan text and its hash. A spoken yes counts only for that one plan,
// only once, and only while the request is still pending. Everything approved is shown back as text.
// No provider is called here and nothing is granted for real.
import crypto from 'node:crypto';

export type Permission = 'read' | 'write' | 'send' | 'spend';
export type RequestState = 'pending' | 'approved' | 'denied' | 'expired';
export interface Actor { ownerId: string }
export interface PermissionRequest {
  id: string; ownerId: string; accountId: string; accountLabel: string; provider: string;
  permission: Permission; feature: string; reason: string; howToGrant: string;
  planText: string; planHash: string; code: string; state: RequestState;
  approvedVia: 'app' | 'voice' | null; createdAt: number; expiresAt: number; decidedAt: number | null;
}
export type Ok<T> = { ok: true } & T;
export type Fail = { ok: false; error: string };
const TTL_MS = 10 * 60 * 1000;
const store = new Map<string, PermissionRequest[]>();
export function resetPermissionRequests(): void { store.clear(); }
const key = (a: Actor) => { const k = String(a?.ownerId ?? ''); if (!k) throw Error('no owner'); return k; };
const mine = (a: Actor) => store.get(key(a)) ?? [];
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const clone = (r: PermissionRequest): PermissionRequest => ({ ...r });
const DENIED = 'access denied';

/** One exact plan, spelled out for the user, with a short code they can say out loud. */
export function requestPermission(actor: Actor, input: any, now = Date.now()): Ok<{ request: PermissionRequest }> | Fail {
  const permission = String(input?.permission ?? '') as Permission;
  if (!['read', 'write', 'send', 'spend'].includes(permission)) return { ok: false, error: 'unknown permission' };
  const accountId = String(input?.accountId ?? '');
  const accountLabel = String(input?.accountLabel ?? '').trim().slice(0, 60);
  const provider = String(input?.provider ?? '').trim().slice(0, 30);
  const feature = String(input?.feature ?? '').trim().slice(0, 40);
  const reason = String(input?.reason ?? '').trim().slice(0, 300);
  if (!accountId || !accountLabel || !provider || !feature) return { ok: false, error: 'a request needs the account, the feature and the reason' };
  if (!reason) return { ok: false, error: 'say why the permission is needed' };
  const howToGrant = String(input?.howToGrant ?? '').trim().slice(0, 300) || `Open Access Center, choose ${accountLabel}, and switch ${permission.toUpperCase()} on. You can also say "approve plan" plus the code below.`;
  const planText = `${permission.toUpperCase()} on ${provider} account "${accountLabel}" for ${feature}. Reason: ${reason}`;
  const planHash = sha(JSON.stringify([key(actor), accountId, permission, feature, planText]));
  const request: PermissionRequest = { id: `pr-${crypto.randomUUID()}`, ownerId: key(actor), accountId, accountLabel, provider, permission, feature, reason, howToGrant, planText, planHash, code: planHash.slice(0, 6).toUpperCase(), state: 'pending', approvedVia: null, createdAt: now, expiresAt: now + TTL_MS, decidedAt: null };
  store.set(key(actor), [...mine(actor), request]);
  return { ok: true, request: clone(request) };
}

export function listRequests(actor: Actor): PermissionRequest[] { return mine(actor).map(clone); }

function decide(actor: Actor, id: string, via: 'app' | 'voice', now: number): PermissionRequest | Fail {
  const list = mine(actor); const i = list.findIndex((r) => r.id === String(id));
  if (i < 0) return { ok: false, error: DENIED };
  const r = list[i];
  if (r.state === 'approved') return { ok: false, error: 'this request was already approved once; ask again for a new one' };
  if (r.state === 'denied') return { ok: false, error: 'this request was denied' };
  if (now > r.expiresAt) { const expired = { ...r, state: 'expired' as RequestState }; const c = [...list]; c[i] = expired; store.set(key(actor), c); return { ok: false, error: 'this request expired; ask again' }; }
  const next: PermissionRequest = { ...r, state: 'approved', approvedVia: via, decidedAt: now };
  const c = [...list]; c[i] = next; store.set(key(actor), c);
  return next;
}

/** In-app approval still has to name the exact plan hash, so a stale screen cannot approve a changed plan. */
export function approveInApp(actor: Actor, id: string, planHash: string, now = Date.now()): Ok<{ request: PermissionRequest; shownBack: string }> | Fail {
  const list = mine(actor); const r = list.find((x) => x.id === String(id));
  if (!r) return { ok: false, error: DENIED };
  if (String(planHash) !== r.planHash) return { ok: false, error: 'that approval does not match this exact plan' };
  const out = decide(actor, id, 'app', now); if ('ok' in out) return out;
  return { ok: true, request: clone(out), shownBack: `Approved in the app: ${out.planText} (plan ${out.planHash.slice(0, 6).toUpperCase()}).` };
}

/**
 * A spoken yes is valid for exactly one plan: the words must name this request's code, the request must still be
 * pending, and it can be used once. The result is shown back to the user as text so the record is not only audio.
 */
export function approveByVoice(actor: Actor, id: string, spoken: string, now = Date.now()): Ok<{ request: PermissionRequest; shownBack: string }> | Fail {
  const list = mine(actor); const r = list.find((x) => x.id === String(id));
  if (!r) return { ok: false, error: DENIED };
  const said = String(spoken ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const code = r.code.toLowerCase();
  if (!new RegExp(`(^| )${code}( |$)`).test(said)) return { ok: false, error: 'the spoken approval did not name this plan code, so nothing was approved' };
  const out = decide(actor, id, 'voice', now); if ('ok' in out) return out;
  return { ok: true, request: clone(out), shownBack: `Approved by voice: ${out.planText} (plan ${out.code}). Spoken approval counted once, for this plan only.` };
}

export function denyRequest(actor: Actor, id: string, now = Date.now()): Ok<{ request: PermissionRequest }> | Fail {
  const list = mine(actor); const i = list.findIndex((r) => r.id === String(id));
  if (i < 0) return { ok: false, error: DENIED };
  const r = list[i];
  if (r.state !== 'pending') return { ok: false, error: `this request is ${r.state}` };
  const next: PermissionRequest = { ...r, state: 'denied', decidedAt: now };
  const c = [...list]; c[i] = next; store.set(key(actor), c);
  return { ok: true, request: clone(next) };
}
