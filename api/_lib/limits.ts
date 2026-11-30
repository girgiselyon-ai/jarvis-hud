// Free-tier limit tracking. Every response from a known provider is observed (never the request, never any key):
// status, the rate-limit headers the provider sends, and an own per-day request counter.
type Doc = Record<string, any>;

export const PROVIDER_HOSTS: Record<string, string> = {
  'api.groq.com': 'groq',
  'generativelanguage.googleapis.com': 'gemini',
  'api.mistral.ai': 'mistral',
  'api.tavily.com': 'tavily',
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
  groq: { label: 'Groq', role: 'main brain, Whisper, Orpheus, vision fallback', note: 'Daily and per-minute caps are read from Groq response headers.', headers: true },
  gemini: { label: 'Gemini', role: 'fallback brain, vision, OCR', note: 'Google does not send remaining quota. Only requests counted by JARVIS and 429 errors are shown.', headers: false },
  mistral: { label: 'Mistral', role: 'third brain', note: 'Shows remaining quota only if Mistral sends rate-limit headers; otherwise own counts and 429 errors.', headers: true },
  tavily: { label: 'Tavily', role: 'web search', note: 'JARVIS counts searches against its own daily cap of 30.', headers: false },
};

export async function limitsView(db: any): Promise<Doc> {
  const day = new Date().toISOString().slice(0, 10);
  const rows: Doc[] = await db.collection('limits').find({ day }).toArray();
  const by: Record<string, Doc> = {};
  for (const r of rows) by[String(r.provider)] = r;
  const providers = Object.entries(FREE_TIER).map(([id, f]) => {
    const r = by[id];
    const s = summarize((r?.headers ?? {}) as Record<string, string>);
    const bill = !!r && r.lastStatus === 402;
    const hot = !!r && (r.lastStatus === 429 || (s.reqLeft !== null && s.reqLeft <= 0) || (s.tokLeft !== null && s.tokLeft <= 0));
    return { id, ...f, today: r?.n ?? 0, errors429: r?.n429 ?? 0, otherErrors: r?.nErr ?? 0, lastAt: r?.lastAt ?? null, lastStatus: r?.lastStatus ?? null, ...s, state: !r ? 'unused today' : bill ? 'NEEDS BILLING' : hot ? 'LIMITED' : 'ok', seenHeaders: !!r?.headers && Object.keys(r.headers).length > 0 };
  });
  const sw: Doc[] = await db.collection('net_audit').find({ type: { $in: ['brain_fallback', 'ladder_skip'] } }).sort({ at: -1 }).limit(12).toArray();
  return { day, providers, switches: sw.map((x) => ({ at: x.at, from: x.target, why: x.detail })) };
}
