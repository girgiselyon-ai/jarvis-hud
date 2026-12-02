import dns from 'node:dns/promises';
import net from 'node:net';
import { dlp } from './gateway.js';
import { geminiMapsModels, geminiSearchModels, masterKey, openSecret, providerModels } from './brain.js';
import { parseCloudflareSecret } from './media-providers.js';

type Doc = Record<string, any>;
const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target: target.slice(0, 120), detail: detail.slice(0, 160) });
};
const DAILY_SEARCH_CAP = 30;
const DAILY_FETCH_CAP = 60;
const MAX_BYTES = 400_000;

/** A search key the user saved in KEYS & LIMITS wins over a server env key. Returns 'off' when a saved key exists but the provider is switched off or unopenable. */
export async function userSearchKey(db: any, id: string): Promise<string | 'off' | null> {
  const c: Doc | null = await db.collection('net_credentials').findOne({ _id: id });
  if (!c) return null;
  const pol: Doc | null = await db.collection('net_policy').findOne({ _id: id });
  const mk = masterKey();
  if (!pol?.enabled || !mk) return 'off';
  try {
    return openSecret(id, c, mk) || 'off';
  } catch {
    return 'off';
  }
}
const OUT_CHARS = 4000;

export async function webStatus(db: any): Promise<Doc> {
  const c: Doc | null = await db.collection('web_conf').findOne({ _id: 'main' });
  const gk = await userSearchKey(db, 'gemini');
  const tk = await userSearchKey(db, 'tavily');
  const keyed = !!(gk && gk !== 'off') || !!(tk && tk !== 'off') || !!(process.env.GEMINI_API_KEY || process.env.TAVILY_API_KEY);
  return { enabled: c?.enabled !== false, keyed, provider: process.env.GEMINI_API_KEY ? 'Gemini grounding, then Tavily' : 'Tavily', mode: keyed ? 'live' : 'off', dailySearchCap: DAILY_SEARCH_CAP, dailyFetchCap: DAILY_FETCH_CAP };
}
export async function setWebEnabled(db: any, on: boolean): Promise<void> {
  await db.collection('web_conf').updateOne({ _id: 'main' }, { $set: { enabled: on } }, { upsert: true });
  await audit(db, 'web_setting', 'web', on ? 'web search and page fetch ON' : 'web search and page fetch OFF');
}

async function gate(db: any, kind: 'search' | 'fetch'): Promise<string | null> {
  const s = await webStatus(db);
  if (!s.enabled) return 'web access is switched off in Settings';
  const day = new Date().toISOString().slice(0, 10);
  const r = await db.collection('web_conf').findOneAndUpdate({ _id: `count-${kind}-${day}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  const n = (r?.value ?? r)?.n ?? 1;
  if (n > (kind === 'search' ? DAILY_SEARCH_CAP : DAILY_FETCH_CAP)) return `daily ${kind} limit reached (${kind === 'search' ? DAILY_SEARCH_CAP : DAILY_FETCH_CAP})`;
  return null;
}

/** Search providers, in the order they are tried. Editable in Settings (net_policy _id "search_ladder").
 *  The provider set derives from the capability matrix (stage 3): a company joins search by its matrix cell. */
import { providersWith, PAID_ONLY } from './provider-records.js';
export async function searchLadder(db: any): Promise<string[]> {
  // PAID_ONLY providers (OpenAI search) are live but approval-gated per call: never in the automatic free ladder.
  const providers = providersWith('search').filter((p) => !PAID_ONLY.some((x) => x.id === p && x.cap === 'search'));
  const d: Doc | null = await db.collection('net_policy').findOne({ _id: 'search_ladder' });
  const order = (Array.isArray(d?.order) ? d!.order : []).map((x: unknown) => String(x)).filter((x: string) => providers.includes(x));
  const uniq = order.filter((x: string, i: number) => order.indexOf(x) === i);
  return [...uniq, ...providers.filter((p) => !uniq.includes(p))];
}

export async function webSearch(db: any, query: unknown): Promise<{ ok: boolean; results?: Array<{ title: string; url: string; snippet: string }>; engine?: string; error?: string }> {
  const q = typeof query === 'string' ? query.trim().slice(0, 300) : '';
  if (!q) return { ok: false, error: 'empty query' };
  const f = dlp(q);
  if (!f.clean) { await audit(db, 'web_search_blocked', 'dlp', `query withheld by DLP (${f.findings.join(', ')})`); return { ok: false, error: `query blocked by DLP (${f.findings.join(', ')})` }; }
  const g = await gate(db, 'search');
  if (g) return { ok: false, error: g };
  const notes: string[] = [];
  for (const prov of await searchLadder(db)) {
    if (prov === 'gemini') {
      const uk = await userSearchKey(db, 'gemini');
      if (uk === 'off') { notes.push('Gemini: off in KEYS & LIMITS'); continue; }
      const gk = uk ?? process.env.GEMINI_API_KEY;
      if (!gk) { notes.push('Gemini: no key'); continue; }
      // Every Gemini search model in order; a 429 or an empty answer moves to the next model.
      for (const gm of geminiSearchModels()) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': gk }, body: JSON.stringify({ contents: [{ parts: [{ text: `Answer this query with current web facts, briefly: ${q}` }] }], tools: [{ google_search: {} }] }), signal: AbortSignal.timeout(15_000) });
          const j: any = await r.json().catch(() => ({}));
          if (r.ok) {
            const cand = j.candidates?.[0];
            const summary = (cand?.content?.parts ?? []).map((p: Doc) => String(p.text ?? '')).join(' ').trim();
            const chunks = Array.isArray(cand?.groundingMetadata?.groundingChunks) ? cand.groundingMetadata.groundingChunks : [];
            const results = chunks.filter((c: Doc) => c.web?.uri).slice(0, 6).map((c: Doc) => ({ title: String(c.web.title ?? c.web.uri).slice(0, 160), url: String(c.web.uri).slice(0, 300), snippet: summary.slice(0, 500) }));
            if (results.length || summary) {
              await audit(db, 'web_search', q, `Gemini grounding on ${gm}, ${results.length} source(s)${notes.length ? ` (after ${notes.join('; ')})` : ''}`);
              return { ok: true, engine: `gemini/${gm}`, results: results.length ? results : [{ title: 'Gemini search summary', url: 'https://ai.google.dev', snippet: summary.slice(0, 500) }] };
            }
            notes.push(`${gm}: empty answer`);
            await audit(db, 'web_search_failed', q, `Gemini grounding on ${gm} returned nothing, next model`);
          } else {
            notes.push(`${gm}: ${r.status}`);
            await audit(db, 'web_search_failed', q, `Gemini grounding on ${gm} said ${r.status}, next model`);
          }
        } catch { notes.push(`${gm}: unreachable`); await audit(db, 'web_search_failed', q, `Gemini grounding on ${gm} unreachable, next model`); }
      }
      continue;
    }
    if (prov === 'tavily') {
      const uk = await userSearchKey(db, 'tavily');
      if (uk === 'off') { notes.push('Tavily: off in KEYS & LIMITS'); continue; }
      const key = uk ?? process.env.TAVILY_API_KEY;
      if (!key) { notes.push('Tavily: no key'); continue; }
      try {
        const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ query: q, max_results: 6, search_depth: 'basic' }), signal: AbortSignal.timeout(12_000) });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) { notes.push(`Tavily: ${r.status}`); await audit(db, 'web_search_failed', q, `Tavily said ${r.status}`); continue; }
        const results = (Array.isArray(j.results) ? j.results : []).slice(0, 6).map((x: Doc) => ({ title: String(x.title ?? '').slice(0, 160), url: String(x.url ?? '').slice(0, 300), snippet: String(x.content ?? '').slice(0, 500) }));
        await audit(db, 'web_search', q, `${results.length} results via Tavily${notes.length ? ` (after ${notes.join('; ')})` : ''}`);
        return { ok: true, engine: 'tavily', results };
      } catch { notes.push('Tavily: unreachable'); await audit(db, 'web_search_failed', q, 'Tavily unreachable or timed out'); }
    }
  }
  const gkAny = await userSearchKey(db, 'gemini');
  const tkAny = await userSearchKey(db, 'tavily');
  if (!(gkAny && gkAny !== 'off') && !(tkAny && tkAny !== 'off') && !process.env.GEMINI_API_KEY && !process.env.TAVILY_API_KEY) {
    const offNote = gkAny === 'off' || tkAny === 'off' ? ' A saved search key is switched OFF in KEYS & LIMITS.' : '';
    await audit(db, 'web_search_failed', q, `no usable search key${offNote ? ' (a saved key is off)' : ''}`);
    return { ok: false, error: `No search key yet. Real web results appear once a search key is added in KEYS & LIMITS or on the server. Nothing was searched.${offNote}` };
  }
  await audit(db, 'web_search_failed', q, `every search provider missed: ${notes.join('; ').slice(0, 140)}`);
  return { ok: false, error: `no search provider answered (${notes.join('; ')})` };
}

export const privateIp = (ip: string): boolean => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:');
};

async function safeUrl(raw: string): Promise<URL | string> {
  let u: URL;
  try { u = new URL(raw); } catch { return 'not a valid URL'; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'only http and https links';
  if (u.username || u.password) return 'links with embedded credentials are refused';
  if (u.port && !['80', '443'].includes(u.port)) return 'only the standard web ports';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return 'local addresses are refused';
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) return 'host not found';
  if (addrs.some((a) => privateIp(a.address))) return 'private or internal addresses are refused';
  return u;
}

const htmlToText = (h: string): string => h
  .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/(p|div|li|h[1-6]|tr|br)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

/** Provider-native page readers (stage C, browser capability): the company reads the page with its own
 *  official tool - Gemini URL context (ai.google.dev/gemini-api/docs/url-context, billed as input tokens)
 *  and Claude web_fetch (platform.claude.com docs: no charge beyond token costs). Direct fetch stays the
 *  final fallback. Every attempt is audited. */
async function geminiPageRead(key: string, url: string): Promise<{ ok: boolean; text?: string; engine?: string; error?: string }> {
  const notes: string[] = [];
  for (const gm of geminiSearchModels()) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Read this page and return its main content as concise plain text, no commentary: ${url}` }] }],
          tools: [{ url_context: {} }],
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) { notes.push(`${gm}: said ${r.status}`); continue; }
      const j: any = await r.json();
      const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text).filter(Boolean).join('\n').trim();
      if (text) return { ok: true, text: text.slice(0, OUT_CHARS), engine: `Gemini URL context (${gm})` };
      notes.push(`${gm}: empty answer`);
    } catch {
      notes.push(`${gm}: unreachable`);
    }
  }
  return { ok: false, error: notes.join('; ') || 'no Gemini model' };
}

async function claudePageRead(key: string, url: string): Promise<{ ok: boolean; text?: string; engine?: string; error?: string }> {
  const model = providerModels('anthropic')[0] ?? 'claude-3-5-haiku-latest';
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        messages: [{ role: 'user', content: `Read this page and return its main content as concise plain text, no commentary: ${url}` }],
        tools: [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 3 }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) return { ok: false, error: `claude said ${r.status}` };
    const j: any = await r.json();
    const text = (Array.isArray(j?.content) ? j.content : []).filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join('\n').trim();
    if (text) return { ok: true, text: text.slice(0, OUT_CHARS), engine: `Claude web_fetch (${model})` };
    return { ok: false, error: 'claude returned no text' };
  } catch {
    return { ok: false, error: 'claude unreachable' };
  }
}

const BROWSER_READERS: Record<string, { label: string; env: string; read: (key: string, url: string) => Promise<{ ok: boolean; text?: string; engine?: string; error?: string }> }> = {
  gemini: { label: 'Gemini', env: 'GEMINI_API_KEY', read: geminiPageRead },
  anthropic: { label: 'Claude', env: 'ANTHROPIC_API_KEY', read: claudePageRead },
};

/** Browser-capable providers in the user's saved ORDER; the declared default when no order is saved. */
export async function browserOrder(db: any): Promise<string[]> {
  const doc: Doc | null = await db.collection('net_policy').findOne({ _id: 'ladder' });
  const saved = (Array.isArray(doc?.order) ? doc!.order : []).map(String);
  const inOrder = saved.filter((id) => id in BROWSER_READERS);
  for (const id of Object.keys(BROWSER_READERS)) if (!inOrder.includes(id)) inOrder.push(id);
  return inOrder;
}

/** Gemini Grounding with Google Maps (ai.google.dev/gemini-api/docs/maps-grounding). Free allowance: 5,000
 *  requests/month on Gemini 3+ models, then $14 per 1,000 queries - JARVIS hard-stops at MAPS_MONTHLY_CAP
 *  (kept under 5,000 because one prompt can spend several billed queries) and never goes paid silently.
 *  The counter is per calendar month; a paid continuation would need its own priced approval, not this tool. */
const MAPS_MONTHLY_CAP = 4500;
export async function mapsStatus(db: any): Promise<{ keyed: boolean; used: number; cap: number }> {
  const gk = await userSearchKey(db, 'gemini');
  const keyed = !!(gk && gk !== 'off') || !!process.env.GEMINI_API_KEY;
  const month = new Date().toISOString().slice(0, 7);
  const r: Doc | null = await db.collection('web_conf').findOne({ _id: `count-maps-${month}` });
  return { keyed, used: Number(r?.n ?? 0), cap: MAPS_MONTHLY_CAP };
}

export async function mapsSearch(db: any, query: unknown, lat?: number, lng?: number): Promise<{ ok: boolean; text?: string; places?: Array<{ title: string; uri: string }>; engine?: string; error?: string }> {
  const q = typeof query === 'string' ? query.trim().slice(0, 300) : '';
  if (!q) return { ok: false, error: 'empty query' };
  const f = dlp(q);
  if (!f.clean) { await audit(db, 'maps_search_blocked', 'dlp', `query withheld by DLP (${f.findings.join(', ')})`); return { ok: false, error: `query blocked by DLP (${f.findings.join(', ')})` }; }
  const st = await webStatus(db);
  if (!st.enabled) return { ok: false, error: 'web access is switched off in Settings' };
  const saved = await userSearchKey(db, 'gemini');
  if (saved === 'off') return { ok: false, error: 'Gemini is switched off in KEYS & LIMITS' };
  const key = saved ?? process.env.GEMINI_API_KEY ?? null;
  if (!key) return { ok: false, error: 'no Gemini key - maps grounding needs one (KEYS & LIMITS)' };
  const month = new Date().toISOString().slice(0, 7);
  const cnt = await db.collection('web_conf').findOneAndUpdate({ _id: `count-maps-${month}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  const n = Number((cnt?.value ?? cnt)?.n ?? 1);
  if (n > MAPS_MONTHLY_CAP) { await audit(db, 'maps_search_blocked', q, `monthly free map allowance used (${MAPS_MONTHLY_CAP}); paid maps needs its own approval`); return { ok: false, error: `Monthly free map allowance used (${MAPS_MONTHLY_CAP} requests). More maps this month is paid ($14 per 1,000) and needs its own approval first.` }; }
  const hasLoc = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng);
  const notes: string[] = [];
  for (const gm of geminiMapsModels()) { // maps grounding needs its own list: only Gemini 3+ models support google_maps with the free monthly allowance
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: q }] }],
          tools: [{ google_maps: {} }],
          ...(hasLoc ? { toolConfig: { retrievalConfig: { latLng: { latitude: lat, longitude: lng } } } } : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) { notes.push(`${gm}: said ${r.status}`); await audit(db, 'maps_search_failed', q, `maps grounding on ${gm} said ${r.status}, next model`); continue; }
      const j: any = await r.json();
      const cand = j?.candidates?.[0];
      const text = (cand?.content?.parts ?? []).map((p: any) => p?.text).filter(Boolean).join('\n').trim();
      const chunks = Array.isArray(cand?.groundingMetadata?.groundingChunks) ? cand.groundingMetadata.groundingChunks : [];
      const places = chunks.map((c: any) => c?.maps).filter((m: any) => m && (m.uri || m.title)).map((m: any) => ({ title: String(m.title ?? '').slice(0, 120), uri: String(m.uri ?? '').slice(0, 300) })).slice(0, 10);
      if (text) {
        await audit(db, 'maps_search', q, `maps grounding on ${gm}, ${places.length} place source(s), request ${n}/${MAPS_MONTHLY_CAP} this month`);
        return { ok: true, text: text.slice(0, OUT_CHARS), places, engine: `Gemini maps grounding (${gm})` };
      }
      notes.push(`${gm}: empty answer`);
    } catch {
      notes.push(`${gm}: unreachable`);
      await audit(db, 'maps_search_failed', q, `maps grounding on ${gm} unreachable, next model`);
    }
  }
  return { ok: false, error: notes.join('; ') || 'no Gemini model answered' };
}

/** Cloudflare AI Search - "search your sources" (developers.cloudflare.com/ai-search): retrieval over the
 *  user's OWN indexed sources in an AI Search instance (uploaded files, a crawled site, R2 or D1). It is
 *  NOT open-web search and is never labeled as such. Free allowance: 1,000 semantic + 1,000 full-text
 *  queries/month included; JARVIS hard-stops at CF_SEARCH_MONTHLY_CAP and never goes paid silently.
 *  The saved Cloudflare key is "ACCOUNT_ID:API_TOKEN" with AI Search:Edit and AI Search:Run permissions.
 *  Creating an instance and indexing content is the user's step in the Cloudflare dashboard. */
const CF_SEARCH_MONTHLY_CAP = 950;
export async function cfSourceStatus(db: any): Promise<{ keyed: boolean; used: number; cap: number }> {
  const sk = await userSearchKey(db, 'cloudflare');
  const keyed = !!(sk && sk !== 'off') || !!process.env.CLOUDFLARE_API_TOKEN;
  const month = new Date().toISOString().slice(0, 7);
  const r: Doc | null = await db.collection('web_conf').findOne({ _id: `count-cfsearch-${month}` });
  return { keyed, used: Number(r?.n ?? 0), cap: CF_SEARCH_MONTHLY_CAP };
}

async function cfInstance(db: any, account: string, token: string): Promise<{ id?: string; error?: string }> {
  const saved: Doc | null = await db.collection('web_conf').findOne({ _id: 'cf-search' });
  if (saved?.instance) return { id: String(saved.instance) };
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai-search/namespaces/default/instances`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return { error: `Cloudflare said ${r.status} while listing AI Search instances` };
    const j: any = await r.json();
    const list = Array.isArray(j?.result) ? j.result : [];
    const first = list.map((x: any) => String(x?.id ?? '')).find(Boolean);
    if (!first) return { error: 'no AI Search instance on this Cloudflare account yet - create one in the Cloudflare dashboard (AI Search), index your files or site there, and JARVIS finds it automatically' };
    await db.collection('web_conf').updateOne({ _id: 'cf-search' }, { $set: { instance: first } }, { upsert: true });
    return { id: first };
  } catch {
    return { error: 'Cloudflare unreachable while listing AI Search instances' };
  }
}

export async function cfSourceSearch(db: any, query: unknown): Promise<{ ok: boolean; text?: string; sources?: Array<{ name: string; score: number | null }>; engine?: string; error?: string }> {
  const q = typeof query === 'string' ? query.trim().slice(0, 500) : '';
  if (!q) return { ok: false, error: 'empty query' };
  const f = dlp(q);
  if (!f.clean) { await audit(db, 'cf_search_blocked', 'dlp', `query withheld by DLP (${f.findings.join(', ')})`); return { ok: false, error: `query blocked by DLP (${f.findings.join(', ')})` }; }
  const saved = await userSearchKey(db, 'cloudflare');
  if (saved === 'off') return { ok: false, error: 'Cloudflare is switched off in KEYS & LIMITS' };
  const secret = saved ?? process.env.CLOUDFLARE_API_TOKEN ?? null;
  if (!secret) return { ok: false, error: 'no Cloudflare key - source search needs one (KEYS & LIMITS, form ACCOUNT_ID:API_TOKEN with AI Search:Edit and AI Search:Run)' };
  const cred = parseCloudflareSecret(secret);
  if (!cred) return { ok: false, error: 'the saved Cloudflare key is not in the form ACCOUNT_ID:API_TOKEN (fix it in KEYS & LIMITS)' };
  const month = new Date().toISOString().slice(0, 7);
  const cnt = await db.collection('web_conf').findOneAndUpdate({ _id: `count-cfsearch-${month}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  const n = Number((cnt?.value ?? cnt)?.n ?? 1);
  if (n > CF_SEARCH_MONTHLY_CAP) { await audit(db, 'cf_search_blocked', q, `monthly free source-search allowance used (${CF_SEARCH_MONTHLY_CAP}); paid queries need their own approval`); return { ok: false, error: `Monthly free source-search allowance used (${CF_SEARCH_MONTHLY_CAP} queries). More this month is paid and needs its own approval first.` }; }
  const inst = await cfInstance(db, cred.account, cred.token);
  if (!inst.id) { await audit(db, 'cf_search_failed', q, inst.error ?? 'no instance'); return { ok: false, error: inst.error ?? 'no AI Search instance' }; }
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${cred.account}/ai-search/namespaces/default/instances/${encodeURIComponent(inst.id)}/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${cred.token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: q }] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) { await audit(db, 'cf_search_failed', q, `instance ${inst.id} search said ${r.status}`); return { ok: false, error: `Cloudflare AI Search said ${r.status}` }; }
    const j: any = await r.json();
    const data = Array.isArray(j?.result?.data) ? j.result.data : (Array.isArray(j?.result?.chunks) ? j.result.chunks : []);
    const chunks = data.map((c: any) => {
      const name = String(c?.filename ?? c?.attributes?.filename ?? c?.file_id ?? 'source').slice(0, 120);
      const text = (Array.isArray(c?.content) ? c.content.map((p: any) => p?.text).filter(Boolean).join('\n') : String(c?.text ?? '')).trim();
      return { name, text, score: typeof c?.score === 'number' ? c.score : null };
    }).filter((c: { text: string }) => c.text).slice(0, 8);
    if (!chunks.length) { await audit(db, 'cf_search_failed', q, `instance ${inst.id} returned no matching content`); return { ok: false, error: 'your AI Search instance has no matching content for that (it may still be indexing, or nothing indexed matches)' }; }
    const sources = chunks.map((c: { name: string; score: number | null }) => ({ name: c.name, score: c.score }));
    const text = chunks.map((c: { name: string; text: string }, i: number) => `[${i + 1}] ${c.name}:\n${c.text}`).join('\n\n').slice(0, OUT_CHARS);
    await audit(db, 'cf_search', q, `instance ${inst.id}, ${chunks.length} chunk(s), request ${n}/${CF_SEARCH_MONTHLY_CAP} this month`);
    return { ok: true, text, sources, engine: `Cloudflare AI Search over YOUR indexed sources (instance ${inst.id}) - not open-web search` };
  } catch {
    await audit(db, 'cf_search_failed', q, 'search request unreachable');
    return { ok: false, error: 'Cloudflare AI Search unreachable' };
  }
}

export async function webFetch(db: any, url: unknown): Promise<{ ok: boolean; url?: string; title?: string; text?: string; truncated?: boolean; engine?: string; error?: string }> {
  const raw = typeof url === 'string' ? url.trim().slice(0, 500) : '';
  if (!raw) return { ok: false, error: 'empty url' };
  const f = dlp(raw);
  if (!f.clean) { await audit(db, 'web_fetch_blocked', 'dlp', `url withheld by DLP (${f.findings.join(', ')})`); return { ok: false, error: `url blocked by DLP (${f.findings.join(', ')})` }; }
  const g = await gate(db, 'fetch');
  if (g) return { ok: false, error: g };
  // Provider-native readers first (browser capability), in the user's ORDER; direct fetch is the final fallback.
  for (const id of await browserOrder(db)) {
    const rd = BROWSER_READERS[id];
    const saved = await userSearchKey(db, id);
    if (saved === 'off') { await audit(db, 'web_fetch_failed', raw, `${rd.label} is switched off, next`); continue; }
    const key = saved ?? process.env[rd.env] ?? null;
    if (!key) continue;
    const res = await rd.read(key, raw);
    if (res.ok && res.text) {
      await audit(db, 'web_fetch', raw, `${res.text.length} chars read via ${res.engine}`);
      return { ok: true, url: raw, text: res.text, truncated: res.text.length >= OUT_CHARS, engine: res.engine };
    }
    await audit(db, 'web_fetch_failed', raw, `${rd.label} native read failed (${res.error ?? 'unknown'}), next`);
  }
  let cur: URL | string = await safeUrl(raw);
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (typeof cur === 'string') { await audit(db, 'web_fetch_refused', raw, cur); return { ok: false, error: cur }; }
      const r = await fetch(cur.toString(), { redirect: 'manual', headers: { 'user-agent': 'JARVIS-HUD/1 (personal assistant, read only)', accept: 'text/html,text/plain,application/json;q=0.9' }, signal: AbortSignal.timeout(10_000) });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { cur = await safeUrl(new URL(r.headers.get('location')!, cur).toString()); continue; }
      if (!r.ok) { await audit(db, 'web_fetch_failed', cur.toString(), `site said ${r.status}`); return { ok: false, error: `site said ${r.status}` }; }
      const ct = (r.headers.get('content-type') ?? '').toLowerCase();
      if (!/(text\/|application\/json|application\/xml|application\/xhtml)/.test(ct)) { await audit(db, 'web_fetch_refused', cur.toString(), `type ${ct.slice(0, 40)} not readable`); return { ok: false, error: `not a readable page (${ct.split(';')[0] || 'unknown type'})` }; }
      const buf = Buffer.from(await r.arrayBuffer()).subarray(0, MAX_BYTES);
      const body = buf.toString('utf8');
      const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
      const text = ct.includes('html') || ct.includes('xml') ? htmlToText(body) : body;
      const out = text.slice(0, OUT_CHARS);
      await audit(db, 'web_fetch', cur.toString(), `${out.length} chars read, text only`);
      return { ok: true, url: cur.toString(), title, text: out, truncated: text.length > out.length };
    }
    return { ok: false, error: 'too many redirects' };
  } catch { await audit(db, 'web_fetch_failed', raw, 'network error or timeout'); return { ok: false, error: 'page unreachable' }; }
}
