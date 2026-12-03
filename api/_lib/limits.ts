import { PROVIDERS_META } from './providers-meta.js';
// Free-tier limit tracking. Every response from a known provider is observed (never the request, never any key):
// status, the rate-limit headers the provider sends, and an own per-day request counter.
type Doc = Record<string, any>;

export const PROVIDER_HOSTS: Record<string, string> = {
  'api.groq.com': 'groq',
  'generativelanguage.googleapis.com': 'gemini',
  'api.tavily.com': 'tavily',
  'api.openai.com': 'openai',
  'api.anthropic.com': 'anthropic',
  'openrouter.ai': 'openrouter',
  'api.cloudflare.com': 'cloudflare',
  'router.huggingface.co': 'huggingface',
  'api-inference.huggingface.co': 'huggingface',
};

export function providerOf(url: string): string | null {
  try { return PROVIDER_HOSTS[new URL(url).hostname] ?? null; } catch { return null; }
}

/** Keep only rate-limit style headers, as plain strings. */
export function limitHeaders(h: { forEach: (cb: (v: string, k: string) => void) => void }): Record<string, string> {
  const out: Record<string, string> = {};
  h.forEach((v, k) => { if (/^(x-ratelimit|retry-after)/i.test(k)) out[k.toLowerCase()] = String(v).slice(0, 40); });
  return out;
}

const n = (v: unknown): number | null => { const x = Number(v); return v !== undefined && v !== '' && Number.isFinite(x) ? x : null; };

/** Summarise the headers into remaining/limit numbers when the provider sent them. */
export function summarize(hd: Record<string, string>): { reqLimit: number | null; reqLeft: number | null; tokLimit: number | null; tokLeft: number | null; reset: string | null; retryAfter: number | null } {
  const pick = (...names: string[]): string | undefined => names.map((k) => hd[k]).find((v) => v !== undefined);
  return {
    reqLimit: n(pick('x-ratelimit-limit-requests', 'x-ratelimit-limit-req-minute', 'x-ratelimit-limit')),
    reqLeft: n(pick('x-ratelimit-remaining-requests', 'x-ratelimit-remaining-req-minute', 'x-ratelimit-remaining')),
    tokLimit: n(pick('x-ratelimit-limit-tokens', 'x-ratelimit-limit-tokens-minute')),
    tokLeft: n(pick('x-ratelimit-remaining-tokens', 'x-ratelimit-remaining-tokens-minute')),
    reset: pick('x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens', 'x-ratelimit-reset') ?? null,
    retryAfter: n(hd['retry-after']),
  };
}

export async function observe(db: any, provider: string, status: number, hd: Record<string, string>): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const inc: Doc = { n: 1 };
  if (status === 429) inc.n429 = 1;
  if (status >= 400 && status !== 429) inc.nErr = 1;
  const set: Doc = { provider, day, lastAt: new Date().toISOString(), lastStatus: status };
  if (Object.keys(hd).length) set.headers = hd;
  await db.collection('limits').updateOne({ _id: `${provider}-${day}` }, { $set: set, $inc: inc }, { upsert: true });
}

/** Known free-tier facts. Numbers marked unverified are not shown as limits. */
export const FREE_TIER: Record<string, { label: string; role: string; note: string; headers: boolean }> = {
  groq: { label: 'Groq', role: 'fallback brain, Whisper, Orpheus', note: 'Daily and per-minute caps are read from Groq response headers.', headers: true },
  gemini: { label: 'Gemini', role: 'main brain, vision, OCR', note: 'Google does not send remaining quota. Only requests counted by JARVIS and 429 errors are shown.', headers: false },
  tavily: { label: 'Tavily', role: 'web search', note: 'JARVIS counts searches against its own daily cap of 30.', headers: false },
};

export async function limitsView(db: any): Promise<Doc> {
  const day = new Date().toISOString().slice(0, 10);
  const rows: Doc[] = await db.collection('limits').find({ day }).toArray();
  const by: Record<string, Doc> = {};
  for (const r of rows) by[String(r.provider)] = r;
  // Every enabled provider (or one with a saved key) gets a card, not only the three with known free-tier numbers.
  const [pols, creds]: [Doc[], Doc[]] = await Promise.all([
    db.collection('net_policy').find({}).toArray(),
    db.collection('net_credentials').find({}).toArray(),
  ]);
  const ids = new Set<string>(['groq']);
  for (const p of pols) if ((p as Doc).enabled) ids.add(String((p as Doc)._id));
  for (const c of creds) ids.add(String((c as Doc)._id));
  const meta = new Map(PROVIDERS_META.map((m) => [m.id, m.name]));
  const providers = [...ids].sort().map((id) => {
    const f = FREE_TIER[id] ?? { label: meta.get(id) ?? id, role: '', note: 'This provider does not publish remaining quota. JARVIS shows the requests it counted and any 429 errors.', headers: false };
    const r = by[id];
    const s = summarize((r?.headers ?? {}) as Record<string, string>);
    const bill = !!r && r.lastStatus === 402;
    const hot = !!r && (r.lastStatus === 429 || (s.reqLeft !== null && s.reqLeft <= 0) || (s.tokLeft !== null && s.tokLeft <= 0));
    return { id, ...f, today: r?.n ?? 0, errors429: r?.n429 ?? 0, otherErrors: r?.nErr ?? 0, lastAt: r?.lastAt ?? null, lastStatus: r?.lastStatus ?? null, ...s, state: !r ? 'unused today' : bill ? 'NEEDS BILLING' : hot ? 'LIMITED' : 'ok', seenHeaders: !!r?.headers && Object.keys(r.headers).length > 0 };
  });
  const sw: Doc[] = await db.collection('net_audit').find({ type: { $in: ['brain_fallback', 'ladder_skip'] } }).sort({ at: -1 }).limit(12).toArray();
  // Reliability dashboard: the same per-day counters aggregated over the last 7 days, so a provider
  //  that keeps hitting 429s or errors is visible as a trend, not only as today. JARVIS-counted only.
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const hist: Doc[] = await db.collection('limits').find({ day: { $gte: since } }).toArray();
  const agg = new Map<string, { calls: number; limited: number; errors: number; lastAt: string; lastStatus: number | null }>();
  for (const h of hist) {
    const id = String(h.provider);
    const cur = agg.get(id) ?? { calls: 0, limited: 0, errors: 0, lastAt: '', lastStatus: null };
    cur.calls += Number(h.n) || 0;
    cur.limited += Number(h.n429) || 0;
    cur.errors += Number(h.nErr) || 0;
    if (String(h.lastAt ?? '') > cur.lastAt) { cur.lastAt = String(h.lastAt ?? ''); cur.lastStatus = h.lastStatus ?? null; }
    agg.set(id, cur);
  }
  const reliability = [...agg.entries()]
    .filter(([, v]) => v.calls > 0)
    .sort((a, b) => b[1].calls - a[1].calls)
    .map(([id, v]) => {
      const bad = v.limited + v.errors;
      const successPct = Math.round(((v.calls - bad) / v.calls) * 1000) / 10;
      return { id, label: (FREE_TIER[id]?.label ?? meta.get(id) ?? id) as string, calls: v.calls, limited: v.limited, errors: v.errors, successPct, lastStatus: v.lastStatus, state: v.calls === 0 ? 'no calls' : v.limited > 0 ? 'LIMITED' : successPct < 90 ? 'FLAKY' : 'ok' };
    });
  return { day, providers, switches: sw.map((x) => ({ at: x.at, from: x.target, why: x.detail })), reliability: { since, days: 7, rows: reliability } };
}
