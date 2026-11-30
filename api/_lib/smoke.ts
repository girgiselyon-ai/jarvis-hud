import { brainAudit } from './brain.js';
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
    return { id, label, status: (r as any).skip ? 'skipped' : r.ok ? 'green' : 'red', ms: Date.now() - t, detail: r.detail.slice(0, 140) };
  } catch (e: any) {
    return { id, label, status: 'red', ms: Date.now() - t, detail: String(e?.message ?? e).slice(0, 140) };
  }
}

const chat = (url: string, key: string, model: string, content: unknown, name: string) => async () => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(11_000), body: JSON.stringify({ model, messages: [{ role: 'user', content }], max_tokens: 8, temperature: 0 }) });
  const j: any = await r.json().catch(() => ({}));
  const t = String(j?.choices?.[0]?.message?.content ?? '').trim();
  if (r.status === 404 && name.startsWith('Gemini')) {
    // Model names are not secrets: list what this key can use so the right default can be picked.
    const raw = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000), body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with OK' }], max_tokens: 8 }) })).text().catch(() => '');
    const nat = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK' }] }], generationConfig: { maxOutputTokens: 8 } }) }).then((x) => x.status).catch(() => 0);
    const m: any = await (await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(6000) })).json().catch(() => ({}));
    const names = (Array.isArray(m?.models) ? m.models : []).filter((x: any) => (x.supportedGenerationMethods ?? []).includes('generateContent')).map((x: any) => String(x.name).replace('models/', '')).filter((x: string) => /flash|pro/.test(x) && !/image|tts|live|audio|embedding|robotics|computer/.test(x));
    return { ok: false, detail: `compat endpoint 404 body: ${raw.replace(/\s+/g, ' ').slice(0, 90)} | native generateContent status ${nat} | usable: ${names.slice(0, 8).join(', ') || 'unknown'}` };
  }
  if (r.status === 402) return { ok: false, detail: `${name} says 402: this account needs billing, so it is not free to use` };
  return r.ok ? { ok: true, detail: `${name} answered (${model})` } : { ok: false, detail: `${name} said ${r.status}${r.status === 429 ? ' (free limit reached)' : ''}: ${String(j?.error?.message ?? t).slice(0, 80)}` };
};

export async function smokeRun(db: any): Promise<Doc> {
  const last: Doc | null = await db.collection('smoke').findOne({ _id: 'last' });
  if (last && Date.now() - new Date(last.at).getTime() < COOLDOWN_S * 1000) return { ok: false, error: `wait ${COOLDOWN_S} seconds between smoke tests (free limits)` };
  await db.collection('smoke').updateOne({ _id: 'last' }, { $set: { at: new Date().toISOString() } }, { upsert: true });
  const gk = process.env.GEMINI_API_KEY, mk = process.env.MISTRAL_API_KEY, qk = process.env.GROQ_API_KEY ?? process.env.API_KEY, tk = process.env.TAVILY_API_KEY, gh = process.env.GITHUB_PR_TOKEN;
  const need = (k: string | undefined, name: string, f: () => Promise<{ ok: boolean; detail: string }>) => async () => (k ? f() : { ok: false, skip: true, detail: `${name}: no key on the server yet` });
  const checks = await Promise.all([
    timed('mongo', 'Memory database', async () => { await db.command({ ping: 1 }); return { ok: true, detail: 'ping ok' }; }),
    timed('groq', 'Brain: Groq', need(qk, 'Groq', chat('https://api.groq.com/openai/v1/chat/completions', qk ?? '', process.env.GROQ_STANDARD_MODEL ?? 'openai/gpt-oss-20b', 'Reply with OK', 'Groq'))),
    timed('gemini', 'Brain: Gemini', need(gk, 'Gemini', async () => {
      const tried: string[] = [];
      for (const m of [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'].filter(Boolean) as string[]) {
        const r = await chat('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', gk ?? '', m, 'Reply with OK', 'Gemini')();
        if (r.ok) return { ok: true, detail: `${r.detail}${tried.length ? `; failed before: ${tried.join(', ')}` : ''}` };
        tried.push(`${m} ${r.detail.slice(0, 40)}`);
      }
      return { ok: false, detail: tried.join(' | ') };
    }, ), 25_000),
    timed('mistral', 'Brain: Mistral', need(mk, 'Mistral', chat('https://api.mistral.ai/v1/chat/completions', mk ?? '', process.env.MISTRAL_MODEL ?? 'mistral-small-latest', 'Reply with OK', 'Mistral'))),
    timed('vision', 'Eyes (vision, synthetic 1x1 image)', need(gk, 'Gemini vision', chat('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', gk ?? '', process.env.GEMINI_MODEL ?? 'gemini-flash-latest', [{ type: 'text', text: 'Reply with OK' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PIXEL}` } }], 'Gemini vision'))),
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
