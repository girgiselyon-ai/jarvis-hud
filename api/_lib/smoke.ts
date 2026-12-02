import { brainAudit, masterKey, openSecret } from './brain.js';
import { verifyKey } from '../network.js';
import { PROVIDERS_META } from './providers-meta.js';
import { mcpList, mcpTools } from './mcp.js';
import { driveStatus } from './drive.js';

type Doc = Record<string, any>;
export interface Check { id: string; label: string; status: 'green' | 'red' | 'skipped'; ms: number; detail: string }

// A 1x1 transparent PNG made by the test itself. No user data is ever sent.
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const COOLDOWN_S = 30;

async function timed(id: string, label: string, fn: () => Promise<{ ok: boolean; skip?: boolean; detail: string }>, ms = 12_000): Promise<Check> {
  const t = Date.now();
  try {
    const r = await Promise.race([fn(), new Promise<{ ok: boolean; detail: string }>((res) => setTimeout(() => res({ ok: false, detail: `no answer in ${ms / 1000}s` }), ms))]);
    return { id, label, status: (r as any).skip ? 'skipped' : r.ok ? 'green' : 'red', ms: Date.now() - t, detail: r.detail.slice(0, 240) };
  } catch (e: any) {
    return { id, label, status: 'red', ms: Date.now() - t, detail: String(e?.message ?? e).slice(0, 240) };
  }
}

const chat = (url: string, key: string, model: string, content: unknown, name: string) => async () => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(11_000), body: JSON.stringify({ model, messages: [{ role: 'user', content }], max_tokens: 8, temperature: 0 }) });
  const j: any = await r.json().catch(() => ({}));
  const t = String(j?.choices?.[0]?.message?.content ?? '').trim();
  if (r.status === 402) return { ok: false, detail: `${name} says 402: this account needs billing, so it is not free to use` };
  return r.ok ? { ok: true, detail: `${name} answered (${model})` } : { ok: false, detail: `${name} said ${r.status}${r.status === 429 ? ' (free limit reached)' : ''}: ${String(j?.error?.message ?? t).slice(0, 80)}` };
};

// Gemini can be reached two ways. The native generateContent endpoint and the
// OpenAI-compat endpoint do not always agree for a key, so the smoke test
// probes both and reports which one answered.
const gemNative = async (gk: string, model: string, parts: unknown[], ms = 7000) => {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': gk }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ contents: [{ parts }], generationConfig: { maxOutputTokens: 8, temperature: 0 } }) });
  const j: any = await r.json().catch(() => ({}));
  const t = Array.isArray(j?.candidates?.[0]?.content?.parts) ? j.candidates[0].content.parts.map((p: any) => String(p?.text ?? '')).join('').trim() : '';
  if (r.ok && t) return { ok: true as const, why: '' };
  return { ok: false as const, why: `${r.status}${r.status === 429 ? ' limit' : ''} ${String(j?.error?.message ?? '').replace(/\s+/g, ' ').slice(0, 44)}`.trim() };
};

const gemCompat = async (gk: string, model: string, content: unknown, ms = 7000) => {
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${gk}` }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ model, messages: [{ role: 'user', content }], max_tokens: 8, temperature: 0 }) });
  const j: any = await r.json().catch(() => ({}));
  const t = String(j?.choices?.[0]?.message?.content ?? '').trim();
  if (r.ok && t) return { ok: true as const, why: '' };
  return { ok: false as const, why: `${r.status}${r.status === 429 ? ' limit' : ''} ${String(j?.error?.message ?? '').replace(/\s+/g, ' ').slice(0, 44)}`.trim() };
};

const errTag = (e: any) => (e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : String(e?.message ?? e).slice(0, 30));

export async function smokeRun(db: any): Promise<Doc> {
  const last: Doc | null = await db.collection('smoke').findOne({ _id: 'last' });
  if (last && Date.now() - new Date(last.at).getTime() < COOLDOWN_S * 1000) return { ok: false, error: `wait ${COOLDOWN_S} seconds between smoke tests (free limits)` };
  await db.collection('smoke').updateOne({ _id: 'last' }, { $set: { at: new Date().toISOString() } }, { upsert: true });
  const gk = process.env.GEMINI_API_KEY, qk = process.env.GROQ_API_KEY ?? process.env.API_KEY, tk = process.env.TAVILY_API_KEY, gh = process.env.GITHUB_PR_TOKEN;
  const need = (k: string | undefined, name: string, f: () => Promise<{ ok: boolean; detail: string }>) => async () => (k ? f() : { ok: false, skip: true, detail: `${name}: no key on the server yet` });
  const checks = await Promise.all([
    timed('mongo', 'Memory database', async () => { await db.command({ ping: 1 }); return { ok: true, detail: 'ping ok' }; }),
    timed('groq', 'Brain: Groq', need(qk, 'Groq', chat('https://api.groq.com/openai/v1/chat/completions', qk ?? '', process.env.GROQ_STANDARD_MODEL ?? 'openai/gpt-oss-20b', 'Reply with OK', 'Groq'))),
    timed('gemini', 'Brain: Gemini', need(gk, 'Gemini', async () => {
      const models = [...new Set([process.env.GEMINI_MODEL, 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'].filter(Boolean) as string[])];
      const tried: string[] = [];
      for (const m of models) {
        let n: { ok: boolean; why: string } = { ok: false, why: 'skip' };
        for (let a = 0; a < 2; a++) {
          try { n = await gemNative(gk ?? '', m, [{ text: 'Reply with OK' }]); } catch (e: any) { n = { ok: false, why: errTag(e) }; }
          if (n.ok) break;
          if (!/^(5|429)/.test(n.why)) break; // 404 and friends: retrying cannot help
          if (a === 0) await new Promise((res) => setTimeout(res, 1200));
        }
        if (n.ok) {
          let c = ' (compat fails)';
          try { if ((await gemCompat(gk ?? '', m, 'Reply with OK')).ok) c = '+compat'; } catch { /* keep */ }
          return { ok: true, detail: `Gemini answered via native${c} (${m})${tried.length ? `; failed: ${tried.join(', ')}` : ''}` };
        }
        tried.push(`${m}:${n.why || 'err'}`);
      }
      // None answered natively: does the compat endpoint behave any differently on the first model?
      try { const c = await gemCompat(gk ?? '', models[0], 'Reply with OK'); tried.push(`compat ${models[0]}:${c.ok ? 'OK' : c.why}`); } catch (e: any) { tried.push(`compat ${models[0]}:${errTag(e)}`); }
      return { ok: false, detail: tried.join(' | ') };
    }), 50_000),
    timed('vision', 'Eyes (vision, synthetic 1x1 image)', need(gk, 'Gemini vision', async () => {
      const m = process.env.GEMINI_MODEL ?? 'gemini-flash-lite-latest';
      let why = '';
      try { const n = await gemNative(gk ?? '', m, [{ text: 'Reply with OK' }, { inline_data: { mime_type: 'image/png', data: PIXEL } }]); if (n.ok) return { ok: true, detail: `Gemini vision answered via native (${m})` }; why = `native ${n.why}`; } catch (e: any) { why = `native ${errTag(e)}`; }
      try { const c = await gemCompat(gk ?? '', m, [{ type: 'text', text: 'Reply with OK' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PIXEL}` } }]); if (c.ok) return { ok: true, detail: `Gemini vision answered via compat (${m})` }; why += ` | compat ${c.why}`; } catch (e: any) { why += ` | compat ${errTag(e)}`; }
      return { ok: false, detail: `vision (${m}): ${why}` };
    }), 20_000),
    timed('web', 'Web search', need(tk, 'Tavily', async () => {
      const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tk}` }, signal: AbortSignal.timeout(11_000), body: JSON.stringify({ query: 'weather', max_results: 1 }) });
      return r.ok ? { ok: true, detail: 'Tavily answered' } : { ok: false, detail: `Tavily said ${r.status}` };
    })),
    timed('mcp', 'MCP servers', async () => {
      const list = (await mcpList(db)).filter((s: Doc) => s.enabled !== false);
      if (!list.length) return { ok: false, skip: true, detail: 'no MCP server added yet' };
      const out = await Promise.all(list.slice(0, 5).map(async (s: Doc) => { const r = await mcpTools(db, String(s._id)); return { n: s.name, ok: !!r.ok && !r.mock, mock: !!r.mock, e: String(r.error ?? '') }; }));
      const bad = out.filter((x) => !x.ok);
      return bad.length ? { ok: false, detail: bad.map((x) => `${x.n}: ${x.mock ? 'MOCK, no key' : x.e.slice(0, 40)}`).join('; ') } : { ok: true, detail: `${out.length} server(s) answered tools/list` };
    }),
    timed('drive', 'Google Drive', async () => { const s = await driveStatus(db); return s.connected ? { ok: true, detail: `connected as ${s.email ?? 'account'}` } : { ok: false, skip: true, detail: s.configured ? 'not connected' : 'not configured' }; }),
    timed('github', 'GitHub PR token (read only)', need(gh, 'GitHub', async () => {
      const r = await fetch('https://api.github.com/rate_limit', { headers: { authorization: `Bearer ${gh}`, 'user-agent': 'jarvis-hud' }, signal: AbortSignal.timeout(11_000) });
      return r.ok ? { ok: true, detail: 'token accepted' } : { ok: false, detail: `GitHub said ${r.status}` };
    })),
  ]);
  // Stage 6: one free auth probe per saved key, for every provider the user connected - brains, image and
  // search providers, and custom OpenAI-compatible services. Paid providers are probed with their free
  // account endpoints (never a paid generation). Mock-mode rows are reported as mock, local customs as browser-only.
  const keyChecks: Array<Promise<Check>> = [];
  const mk = masterKey();
  const savedCreds: Doc[] = await db.collection('net_credentials').find({}).toArray();
  const savedRegs: Doc[] = await db.collection('net_registry').find({}).toArray();
  const savedPols: Doc[] = await db.collection('net_policy').find({}).toArray();
  for (const c of savedCreds) {
    const id = String(c._id);
    const reg = savedRegs.find((r) => String(r._id) === id) ?? null;
    const name = reg ? String(reg.name) : PROVIDERS_META.find((p) => p.id === id)?.name ?? id;
    const pol = savedPols.find((p) => String(p._id) === id);
    const tag = pol?.mode === 'mock' ? ' (MOCK mode)' : pol?.enabled ? '' : ' (off)';
    if (reg?.local === true) { keyChecks.push(Promise.resolve({ id: `key-${id}`, label: `Key: ${name}${tag}`, status: 'skipped' as const, ms: 0, detail: 'local provider: reachable from your browser only, the cloud cannot probe it' })); continue; }
    if (!mk) { keyChecks.push(Promise.resolve({ id: `key-${id}`, label: `Key: ${name}${tag}`, status: 'red' as const, ms: 0, detail: 'master key missing on the server: the saved key cannot be opened' })); continue; }
    let secret = '';
    try { secret = openSecret(id, c, mk); } catch { /* below */ }
    if (!secret) { keyChecks.push(Promise.resolve({ id: `key-${id}`, label: `Key: ${name}${tag}`, status: 'red' as const, ms: 0, detail: 'saved key could not be opened' })); continue; }
    keyChecks.push(timed(`key-${id}`, `Key: ${name}${tag}`, async () => {
      const v = await verifyKey(id, secret, reg);
      if (v.status === 'verified') return { ok: true, detail: `saved key verified${v.note ? ` (${v.note})` : ''}` };
      if (v.status === 'unverified') return { ok: false, skip: true, detail: 'no free probe exists for this provider' };
      return { ok: false, detail: `saved key rejected${v.note ? `: ${v.note}` : ''}` };
    }));
  }
  checks.push(...await Promise.all(keyChecks));
  const red = checks.filter((c) => c.status === 'red').length;
  const green = checks.filter((c) => c.status === 'green').length;
  const result = { ok: true as const, at: new Date().toISOString(), overall: red ? 'red' : 'green', green, red, skipped: checks.length - green - red, checks };
  await db.collection('smoke').updateOne({ _id: 'last' }, { $set: { at: result.at, overall: result.overall, checks } }, { upsert: true });
  await brainAudit(db, 'smoke_test', 'all', `${result.overall.toUpperCase()}: ${green} green, ${red} red, ${result.skipped} skipped`);
  return result;
}

export async function smokeLast(db: any): Promise<Doc | null> {
  const l: Doc | null = await db.collection('smoke').findOne({ _id: 'last' });
  return l?.checks ? { at: l.at, overall: l.overall, checks: l.checks } : null;
}
