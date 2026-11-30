// Provider accounts, one owner only. An account (and its key) belongs to exactly one user.
// Nothing here is shared, inherited or borrowed between users, and there is no platform or owner fallback:
// when a user has no usable account for a feature, the feature is blocked instead of using someone else's.
// This module calls no provider and stores nothing outside the process. Owner ids are plain values, so it carries
// no dependency on the identity layer.
import crypto from 'node:crypto';

export type Plan = 'free' | 'paid' | 'mixed' | 'team';
export const PROVIDERS = ['google', 'openai', 'anthropic', 'groq'] as const;
export type ProviderId = (typeof PROVIDERS)[number];
export const FEATURES = ['chat', 'images', 'video', 'audio', 'web_search', 'files', 'code'] as const;
export type Feature = (typeof FEATURES)[number];
export interface Perms { read: boolean; write: boolean; send: boolean; spend: boolean }
export interface Actor { ownerId: string }
export interface ProviderAccount {
  id: string; ownerId: string; provider: ProviderId; label: string; plan: Plan;
  spendCapUsd: number; quotaTokens: number | null; quotaReportedAt: number | null; enabled: boolean; perms: Perms; status: 'mock' | 'not_connected' | 'connected' | 'expired';
}
export type Fail = { ok: false; error: string };
export type Ok<T> = { ok: true } & T;

const store = new Map<string, ProviderAccount[]>();
const routes = new Map<string, Record<string, string>>();
const brains = new Map<string, string>();
/** Tests only. */
export function resetProviderAccounts(): void { store.clear(); routes.clear(); brains.clear(); }

const key = (actor: Actor) => { const k = String(actor?.ownerId ?? ''); if (!k) throw Error('no owner'); return k; };
const mine = (actor: Actor) => store.get(key(actor)) ?? [];
const clone = (a: ProviderAccount): ProviderAccount => ({ ...a, perms: { ...a.perms } });
const DENIED = 'access denied';

function clean(input: any): { label: string; plan: Plan; spendCapUsd: number; perms: Perms; provider: ProviderId } | Fail {
  const provider = String(input?.provider ?? '') as ProviderId;
  if (!PROVIDERS.includes(provider)) return { ok: false, error: 'unknown provider' };
  const label = String(input?.label ?? '').trim().slice(0, 60);
  if (!label) return { ok: false, error: 'an account needs a label' };
  const plan = String(input?.plan ?? 'free') as Plan;
  if (!['free', 'paid', 'mixed', 'team'].includes(plan)) return { ok: false, error: 'unknown plan' };
  const cap = Number(input?.spendCapUsd ?? 0);
  if (!Number.isFinite(cap) || cap < 0 || cap > 5000) return { ok: false, error: 'spend cap must be between 0 and 5000' };
  const p = input?.perms ?? {};
  return { label, plan, spendCapUsd: Math.round(cap), provider, perms: { read: p.read !== false, write: p.write === true, send: p.send === true, spend: p.spend === true } };
}

/** The caller's own accounts only. Another user's accounts never appear, not even as a count. */
export function listAccounts(actor: Actor): ProviderAccount[] { return mine(actor).map(clone); }

export function addAccount(actor: Actor, input: unknown): Ok<{ account: ProviderAccount }> | Fail {
  const c = clean(input); if ('ok' in c) return c;
  const account: ProviderAccount = { id: `pa-${crypto.randomUUID()}`, ownerId: key(actor), provider: c.provider, label: c.label, plan: c.plan, spendCapUsd: c.spendCapUsd, quotaTokens: null, quotaReportedAt: null, enabled: false, perms: c.perms, status: 'mock' };
  store.set(key(actor), [...mine(actor), account]);
  return { ok: true, account: clone(account) };
}

/** Only the owner can change an account. An unknown id and another user's id give the same answer, so nothing leaks. */
export function patchAccount(actor: Actor, id: string, patch: unknown): Ok<{ account: ProviderAccount }> | Fail {
  const list = mine(actor); const i = list.findIndex((a) => a.id === String(id));
  if (i < 0) return { ok: false, error: DENIED };
  const cur = list[i];
  const next: ProviderAccount = { ...cur, perms: { ...cur.perms } };
  const p: any = patch ?? {};
  if (typeof p.label === 'string') { const l = p.label.trim().slice(0, 60); if (!l) return { ok: false, error: 'an account needs a label' }; next.label = l; }
  if (p.plan !== undefined) { if (!['free', 'paid', 'mixed', 'team'].includes(String(p.plan))) return { ok: false, error: 'unknown plan' }; next.plan = String(p.plan) as Plan; }
  if (p.spendCapUsd !== undefined) { const c = Number(p.spendCapUsd); if (!Number.isFinite(c) || c < 0 || c > 5000) return { ok: false, error: 'spend cap must be between 0 and 5000' }; next.spendCapUsd = Math.round(c); }
  if (p.quotaTokens !== undefined || p.monthlyTokenQuota !== undefined) return { ok: false, error: 'quota is read from the provider, not typed' };
  if (p.enabled !== undefined) next.enabled = p.enabled === true;
  if (p.perms && typeof p.perms === 'object') for (const k of ['read', 'write', 'send', 'spend'] as const) if (p.perms[k] !== undefined) next.perms[k] = p.perms[k] === true;
  const copy = [...list]; copy[i] = next; store.set(key(actor), copy);
  return { ok: true, account: clone(next) };
}

export function removeAccount(actor: Actor, id: string): Ok<Record<string, never>> | Fail {
  const list = mine(actor); const i = list.findIndex((a) => a.id === String(id));
  if (i < 0) return { ok: false, error: DENIED };
  store.set(key(actor), list.filter((a) => a.id !== String(id)));
  const r = { ...(routes.get(key(actor)) ?? {}) };
  for (const f of Object.keys(r)) if (r[f] === String(id)) delete r[f];
  routes.set(key(actor), r);
  if (brains.get(key(actor)) === String(id)) brains.delete(key(actor));
  return { ok: true };
}

/** Which account a feature uses for this owner. A route to an account the owner does not have is refused. */
export function setFeatureAccount(actor: Actor, feature: Feature, accountId: string | null): Ok<Record<string, never>> | Fail {
  if (!FEATURES.includes(String(feature) as Feature)) return { ok: false, error: 'unknown feature' };
  const r = { ...(routes.get(key(actor)) ?? {}) };
  if (accountId === null || accountId === '') delete r[String(feature)];
  else {
    if (!mine(actor).some((a) => a.id === String(accountId))) return { ok: false, error: DENIED };
    r[String(feature)] = String(accountId);
  }
  routes.set(key(actor), r);
  return { ok: true };
}
export function featureAccount(actor: Actor, feature: Feature): string | null { return (routes.get(key(actor)) ?? {})[String(feature)] ?? null; }

/** The account a feature may actually use, or the honest reason it cannot. There is no fallback to anyone else's account. */
export function resolveFeatureAccount(actor: Actor, feature: Feature): Ok<{ account: ProviderAccount }> | Fail {
  const id = featureAccount(actor, feature);
  if (!id) return { ok: false, error: 'not set' };
  const a = mine(actor).find((x) => x.id === id);
  if (!a) return { ok: false, error: DENIED };
  if (!a.enabled) return { ok: false, error: 'that account is disabled' };
  return { ok: true, account: clone(a) };
}

/** Permission check on one account of this owner. Spend is only ever allowed inside the account's cap. */
export function canUse(actor: Actor, accountId: string, perm: keyof Perms, amountUsd = 0): Ok<Record<string, never>> | Fail {
  const a = mine(actor).find((x) => x.id === String(accountId));
  if (!a) return { ok: false, error: DENIED };
  if (!a.enabled) return { ok: false, error: 'that account is disabled' };
  if (!a.perms[perm]) return { ok: false, error: `that account has no ${perm} permission` };
  if (perm === 'spend' && Number(amountUsd) > a.spendCapUsd) return { ok: false, error: 'that amount is over the account spend cap' };
  return { ok: true };
}

/** The user's main brain: one per user account, chosen from their own accounts, defaulting to a Google/Gemini account. */
export function setMainBrain(actor: Actor, accountId: string | null): Ok<Record<string, never>> | Fail {
  if (accountId === null || accountId === '') { brains.delete(key(actor)); return { ok: true }; }
  const a = mine(actor).find((x) => x.id === String(accountId));
  if (!a) return { ok: false, error: DENIED };
  if (!a.enabled) return { ok: false, error: 'that account is disabled' };
  brains.set(key(actor), String(accountId));
  return { ok: true };
}
export interface BrainSelection { account: ProviderAccount; source: 'user' | 'default' }
/**
 * One main brain per user account. Default is the user's own Google/Gemini account when one exists; otherwise there is
 * none and JARVIS asks. Once the user chooses, that choice holds: if the chosen account is removed or disabled the answer
 * is "ask the user", never a silent switch to another account.
 */
export function mainBrain(actor: Actor): BrainSelection | null {
  const list = mine(actor);
  const id = brains.get(key(actor));
  if (id) {
    const a = list.find((x) => x.id === id);
    if (!a || !a.enabled) return null;
    return { account: clone(a), source: 'user' };
  }
  const g = list.find((a) => a.provider === 'google' && a.enabled);
  return g ? { account: clone(g), source: 'default' } : null;
}
/** Quota is never typed by a user: a connected provider reports it, and until then it stays unknown. */
export function setQuotaFromProvider(actor: Actor, accountId: string, totalTokens: number, now = Date.now()): Ok<{ account: ProviderAccount }> | Fail {
  const list = mine(actor); const i = list.findIndex((a) => a.id === String(accountId));
  if (i < 0) return { ok: false, error: DENIED };
  const n = Number(totalTokens);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: 'quota must be zero or more' };
  const next: ProviderAccount = { ...list[i], quotaTokens: Math.round(n), quotaReportedAt: now };
  const c = [...list]; c[i] = next; store.set(key(actor), c);
  return { ok: true, account: clone(next) };
}
