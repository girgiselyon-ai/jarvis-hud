/**
 * Stage 1: the unified Provider Record — one record per company, built as a READ LAYER
 * over the existing stores (net_credentials, net_policy, net_registry, media opts, ladders).
 * Nothing here changes behavior: routing, chains and limits still read the old stores.
 * Later stages move reads to this layer one capability at a time, then the storage.
 *
 * Capability status vocabulary (honest, declared product data):
 *  live        — wired in JARVIS and working today
 *  not_wired   — the company offers something here, JARVIS does not use it yet
 *  planned     — committed in the staged plan, not built
 *  not_offered — the company has no such offering
 */
import { mediaJobs } from './data/media.js';
import { PROVIDERS_META } from './providers-meta.js';
import { countedFilter } from './budget.js';

type Doc = Record<string, any>;

export type CapabilityId = 'brain' | 'images' | 'search' | 'video' | 'voice' | 'browser' | 'maps' | 'sources';
export type CapabilityStatus = 'live' | 'not_wired' | 'planned' | 'not_offered';
export const CAPABILITY_IDS: CapabilityId[] = ['brain', 'images', 'search', 'video', 'voice', 'browser', 'maps', 'sources'];

export interface ProviderRecord {
  id: string;
  company: string;
  name: string;
  origin: 'builtin' | 'registry';
  key: { saved: boolean; last4: string | null; status: string | null; verifyNote: string };
  enabled: boolean;
  monthlyLimitUsd: number;
  dailyAlertUsd: number | null;
  dayUsd: number;
  ladderRank: number | null; // position in the saved brain ladder, null if not placed
  capabilities: Record<CapabilityId, CapabilityStatus>;
  local: boolean;
  quality: number; // declared rough score 1-5, 0 = undeclared (never quality-picked)
  privacy: PrivacyTier;
  baseUrl?: string;
  model?: string;
}

/** Static capability matrix per company. Only 'live' where JARVIS wires it today. */
const CAPS: Record<string, Record<CapabilityId, CapabilityStatus>> = {
  gemini: { brain: 'live', images: 'live', search: 'live', video: 'planned', voice: 'live', browser: 'live', maps: 'live', sources: 'not_offered' },
  openai: { brain: 'live', images: 'live', search: 'live', video: 'planned', voice: 'live', browser: 'planned', maps: 'not_offered', sources: 'not_offered' }, // search/voice live via priced approval cards (paid-tools.ts), NEVER in the automatic free ladder/chain; browser = computer-use-preview: PLANNED, needs a stateful execution host (Elyon's call 2026-12-02), no mock
  anthropic: { brain: 'live', images: 'not_offered', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'live', maps: 'not_offered', sources: 'not_offered' },
  openrouter: { brain: 'live', images: 'live', search: 'not_offered', video: 'not_offered', voice: 'live', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' }, // voice: free :free TTS models in the server chain + paid models via priced approval cards
  groq: { brain: 'live', images: 'not_offered', search: 'not_offered', video: 'not_offered', voice: 'live', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' },
  manus: { brain: 'live', images: 'not_offered', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' },
  cloudflare: { brain: 'not_offered', images: 'live', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'live' },
  huggingface: { brain: 'not_offered', images: 'live', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' },
  tavily: { brain: 'not_offered', images: 'not_offered', search: 'live', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' },
  pollinations: { brain: 'not_offered', images: 'live', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' },
};
/** Task types the chat classifier can route by (stage 3.5). */
export type TaskType = 'quick' | 'analysis' | 'code' | 'writing';
/** Declared task strengths per company: honest product data. In automatic mode a task type prefers an
 *  enabled provider declared strong at it, in the user's ORDER; anything not listed is never strength-picked.
 *  Groq is the quick base; registry customs declare no strengths. */
export const TASK_STRENGTHS: Record<string, TaskType[]> = {
  gemini: ['analysis', 'code'],
  anthropic: ['analysis', 'writing', 'code'],
  openai: ['code', 'analysis', 'writing'],
  openrouter: ['analysis'],
  groq: ['quick'],
};

export type PrivacyTier = 'cloud' | 'local';
/** Declared product data, like TASK_STRENGTHS: an honest rough quality score (1-5) and where the
 *  data goes. In automatic mode, analysis/code picks the strongest-quality enabled match in the
 *  user's ORDER (ties keep ORDER); quick/writing keep plain ORDER. A provider with no declared
 *  score is never quality-picked. Registry customs declare no score; their privacy follows `local`. */
export const PROVIDER_QUALITY: Record<string, { quality: number; privacy: PrivacyTier }> = {
  anthropic: { quality: 5, privacy: 'cloud' },
  openai: { quality: 5, privacy: 'cloud' },
  gemini: { quality: 4, privacy: 'cloud' },
  openrouter: { quality: 3, privacy: 'cloud' },
  groq: { quality: 3, privacy: 'cloud' },
  manus: { quality: 3, privacy: 'cloud' },
};
/** Builtin providers with a real free tier JARVIS uses by default: their pricing counts as known ($0),
 *  so automatic calls never pause for an approval (Elyon's product directive 2026-12-03:
 *  "known free-tier providers come marked pricingKnown by default"). Read as the EFFECTIVE default
 *  when no policy record exists; an existing record keeps whatever the user set until they toggle it.
 *  Paid providers (openai, anthropic, manus) stay unpriced-known=false: every call asks first. */
export const FREE_PRICING_KNOWN: ReadonlySet<string> = new Set(['groq', 'gemini', 'openrouter', 'tavily', 'cloudflare', 'huggingface', 'pollinations']);

/** Calls whose cost is PROVEN to be zero, as provider + model rules. Default deny: a call matching none of
 *  these is not free, whatever its estimate or its provider's pricing class.
 *
 *  FREE_PRICING_KNOWN above is NOT this test and must never be used as one. It says a provider HAS a free
 *  tier, not that a given call costs nothing: openrouter is in it and bills every model id without a :free
 *  suffix, and gemini is in it while every gemini call this app makes is billed. Reading membership there as
 *  "this call is free" is what once let a paid OpenRouter call through a free-only cap fallback, and what let
 *  ordinary replies under one cent skip the global monthly cap.
 *
 *  Adding a provider here needs evidence that its exact model costs nothing. Nothing else qualifies. */
export const ZERO_COST_CALLS: ReadonlyArray<{ provider: string; model: RegExp; why: string }> = [
  { provider: 'groq', model: /./, why: "the deployment key is Groq's free plan: limits.ts counts its requests and no Groq chat model bills per token here" },
  { provider: 'openrouter', model: /:free$/i, why: 'OpenRouter bills nothing only for the model ids it marks :free; every other id on that provider is paid' },
];

/** The zero-cost rule for one exact call. Unproven means not eligible, and not exempt. */
export function zeroCostCall(provider: string, model: string): boolean {
  const m = String(model ?? '');
  return ZERO_COST_CALLS.some((r) => r.provider === provider && r.model.test(m));
}

/** Whether a provider has any zero-cost model at all, for a cheap pre-check before a budget hold is taken. */
export function providerMayBeFree(id: string): boolean {
  return ZERO_COST_CALLS.some((r) => r.provider === id);
}

/** Task types that prefer the highest declared quality among strength-matched providers. */
export const QUALITY_ROUTED: ReadonlySet<TaskType> = new Set(['analysis', 'code']);

/** Live but PAID, approval-gated capabilities that must never join an automatic free chain. Declared product data:
 *  OpenAI search and voice run only through priced approval cards (paid-tools.ts). */
export const PAID_ONLY: Array<{ id: string; cap: CapabilityId }> = [{ id: 'openai', cap: 'search' }, { id: 'openai', cap: 'voice' }];

/** Ids of builtin companies whose matrix cell for `cap` is live today. Stage 2+: capability consumers derive their provider sets from here instead of keeping their own hardcoded lists. */
export function providersWith(cap: CapabilityId): string[] {
  return PROVIDERS_META.filter((p) => (CAPS[p.id] ?? NO_CAPS)[cap] === 'live').map((p) => p.id);
}

/** Declared default order of the image fallback chain, free first then paid: product data, like TASK_STRENGTHS.
 *  The user's saved order always overrides it; this is only the fresh-install default and the fallback when a saved chain is invalid. */
const IMAGE_CHAIN_RANK: Record<string, number> = { cloudflare: 1, pollinations: 2, huggingface: 3, openrouter: 4, gemini: 5, openai: 6 };
/** The default chain for a capability: every company whose matrix cell is live for it, in its declared rank. */
export function defaultChain(cap: CapabilityId): string[] {
  return PROVIDERS_META.filter((p) => (CAPS[p.id] ?? NO_CAPS)[cap] === 'live' && IMAGE_CHAIN_RANK[p.id] !== undefined)
    .sort((a, b) => IMAGE_CHAIN_RANK[a.id] - IMAGE_CHAIN_RANK[b.id])
    .map((p) => p.id);
}

const NO_CAPS: Record<CapabilityId, CapabilityStatus> = { brain: 'not_offered', images: 'not_offered', search: 'not_offered', video: 'not_offered', voice: 'not_offered', browser: 'not_offered', maps: 'not_offered', sources: 'not_offered' };
/** Custom (OpenAI-compatible) providers are chat brains only. */
const REGISTRY_CAPS: Record<CapabilityId, CapabilityStatus> = { ...NO_CAPS, brain: 'live' };

/** Build the unified records from the current stores. Zero behavior change: read-only. */
export async function providerRecords(db: any): Promise<ProviderRecord[]> {
  const [creds, pols, regs, ladderDoc, budgetRows, mediaRows] = await Promise.all([
    db.collection('net_credentials').find({}).toArray(),
    db.collection('net_policy').find({}).toArray(),
    db.collection('net_registry').find({}).sort({ createdAt: 1 }).limit(10).toArray(),
    db.collection('net_policy').findOne({ _id: 'ladder' }),
    db.collection('net_budget').find(countedFilter()).toArray(),
    mediaJobs(db).find({}).toArray(),
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const dayUsd = new Map<string, number>();
  for (const r of budgetRows.filter((x) => x.day === day)) dayUsd.set(String(r.provider), +(((dayUsd.get(String(r.provider)) ?? 0) + (r.usd ?? 0)).toFixed(4)));
  for (const r of mediaRows) if (String(r.createdAt ?? '') >= day && r.provider && Number(r.spentUsd) > 0) dayUsd.set(String(r.provider), +(((dayUsd.get(String(r.provider)) ?? 0) + Number(r.spentUsd)).toFixed(4)));
  const ladder: string[] = Array.isArray(ladderDoc?.order) ? ladderDoc!.order.map(String) : [];

  const mk = (id: string, company: string, name: string, origin: ProviderRecord['origin'], caps: Record<CapabilityId, CapabilityStatus>, extra?: Partial<ProviderRecord>): ProviderRecord => {
    const c: Doc | null = creds.find((x: Doc) => x._id === id) ?? null;
    const pol: Doc | null = pols.find((x: Doc) => x._id === id) ?? null;
    const rank = ladder.indexOf(id);
    return {
      id, company, name, origin,
      key: { saved: !!c, last4: c?.last4 ?? null, status: c?.status ?? null, verifyNote: c?.verifyNote ?? '' },
      enabled: !!pol?.enabled,
      monthlyLimitUsd: Number(pol?.monthlySpendLimitUsd ?? 0),
      dailyAlertUsd: pol?.dailySpendLimitUsd === null || pol?.dailySpendLimitUsd === undefined ? null : Number(pol.dailySpendLimitUsd),
      dayUsd: dayUsd.get(id) ?? 0,
      ladderRank: rank === -1 ? null : rank + 1,
      capabilities: caps,
      local: false,
      quality: PROVIDER_QUALITY[id]?.quality ?? 0,
      privacy: PROVIDER_QUALITY[id]?.privacy ?? 'cloud',
      ...extra,
    };
  };

  const out: ProviderRecord[] = [];
  for (const p of PROVIDERS_META) out.push(mk(p.id, p.company, p.name, p.origin, CAPS[p.id] ?? NO_CAPS, p.noKey ? { key: { saved: false, last4: null, status: null, verifyNote: '' }, enabled: true } : {}));
  for (const r of regs as Doc[]) {
    out.push(mk(String(r._id), String(r.name), String(r.name), 'registry', REGISTRY_CAPS, { local: r.local === true, privacy: r.local === true ? 'local' : 'cloud', baseUrl: String(r.baseUrl ?? ''), model: String(r.model ?? '') }));
  }
  return out;
}
