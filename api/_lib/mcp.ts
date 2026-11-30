import { classifyTool, blockedMsg } from './risk.js';
// MCP client for REMOTE servers only (streamable HTTP, JSON-RPC). Vercel cannot run stdio servers.
// Safety: https only, public hosts only, a tool must be on the server's allowlist (empty by default), arguments pass DLP,
// output is untrusted, truncated text and never an instruction. Keys come from server env vars, never from the browser.
import { brainAudit } from './brain.js';
import { dlp } from './gateway.js';
import { checkUrl } from './research.js';

type Doc = Record<string, any>;
const OUT_CHARS = 3000;
const DAILY_CAP = 40;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const ENV_RE = /^[A-Z][A-Z0-9_]{2,40}$/;

export interface McpServer { _id: string; name: string; url: string; authEnv?: string; allow: string[]; enabled: boolean }

export async function mcpList(db: any): Promise<Doc[]> {
  const rows: Doc[] = await db.collection('mcp_servers').find({}).sort({ name: 1 }).limit(30).toArray();
  return rows.map((r) => ({ id: r._id, name: r.name, url: r.url, allow: r.allow ?? [], enabled: r.enabled !== false, keyed: r.authEnv ? !!process.env[r.authEnv] : true, mode: r.authEnv && !process.env[r.authEnv] ? 'mock' : 'live' }));
}

export async function mcpSave(db: any, b: Doc): Promise<Doc> {
  const id = String(b.id ?? '').toLowerCase();
  if (!ID_RE.test(id)) return { ok: false, error: 'id: 2-31 lowercase letters, numbers, -' };
  const name = String(b.name ?? id).slice(0, 60);
  const url = String(b.url ?? '').trim();
  if (!/^https:\/\//i.test(url)) return { ok: false, error: 'server URL must start with https://' };
  const bad = await checkUrl(url);
  if (bad) return { ok: false, error: `server URL refused: ${bad}` };
  const authEnv = b.authEnv ? String(b.authEnv) : '';
  if (authEnv && !ENV_RE.test(authEnv)) return { ok: false, error: 'authEnv must be an UPPER_CASE variable name, never the key itself' };
  const d = dlp(`${name} ${url}`);
  if (!d.clean) return { ok: false, error: `blocked by DLP (${d.findings.join(', ')})` };
  const prev = await db.collection('mcp_servers').findOne({ _id: id });
  // Any change to the URL or key variable clears the allowlist: you approved tools for that exact server.
  const keep = prev && prev.url === url && (prev.authEnv ?? '') === authEnv;
  await db.collection('mcp_servers').updateOne({ _id: id }, { $set: { name, url, authEnv, allow: keep ? prev.allow ?? [] : [], enabled: prev?.enabled ?? true } }, { upsert: true });
  await brainAudit(db, 'mcp_server_saved', id, url.slice(0, 100));
  return { ok: true, id };
}
export async function mcpAllow(db: any, id: string, tools: unknown): Promise<Doc> {
  const list = (Array.isArray(tools) ? tools : []).map((t) => String(t)).filter((t) => /^[A-Za-z0-9_.-]{1,64}$/.test(t)).slice(0, 30);
  const r = await db.collection('mcp_servers').updateOne({ _id: id }, { $set: { allow: list } });
  if (!r.modifiedCount) return { ok: false, error: 'unknown server' };
  await brainAudit(db, 'mcp_allowlist', id, `${list.length} tool(s) allowed`);
  return { ok: true };
}
export async function mcpRemove(db: any, id: string): Promise<Doc> {
  await db.collection('mcp_servers').deleteOne({ _id: id });
  await brainAudit(db, 'mcp_server_removed', id);
  return { ok: true };
}

type Fetcher = (url: string, init: any) => Promise<any>;
async function rpc(s: Doc, method: string, params: Doc, f: Fetcher, session?: string): Promise<{ ok: true; result: any; session?: string } | { ok: false; error: string }> {
  const bad = await checkUrl(s.url);
  if (bad) return { ok: false, error: `server URL refused: ${bad}` };
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (s.authEnv && process.env[s.authEnv]) headers.authorization = `Bearer ${process.env[s.authEnv]}`;
  if (session) headers['mcp-session-id'] = session;
  try {
    const r = await f(s.url, { method: 'POST', headers, redirect: 'manual', signal: AbortSignal.timeout(15_000), body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (!r.ok) return { ok: false, error: `server said ${r.status}` };
    const text = String(await r.text()).slice(0, 400_000);
    // Streamable HTTP may answer as an event stream: take the last data line that parses.
    let msg: Doc | null = null;
    if (/^\s*\{/.test(text)) { try { msg = JSON.parse(text); } catch { /* fall through */ } }
    if (!msg) for (const line of text.split('\n')) { if (line.startsWith('data:')) { try { msg = JSON.parse(line.slice(5)); } catch { /* skip */ } } }
    if (!msg) return { ok: false, error: 'unreadable reply' };
    if (msg.error) return { ok: false, error: String(msg.error.message ?? 'server error').slice(0, 120) };
    return { ok: true, result: msg.result, session: r.headers?.get?.('mcp-session-id') ?? session };
  } catch (e: any) { return { ok: false, error: e?.name === 'TimeoutError' ? 'timeout' : 'server unreachable' }; }
}

async function open(s: Doc, f: Fetcher): Promise<{ ok: true; session?: string } | { ok: false; error: string }> {
  const i = await rpc(s, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'jarvis-hud', version: '1' } }, f);
  if (!i.ok) return i;
  return { ok: true, session: i.session };
}

export async function mcpTools(db: any, id: string, f: Fetcher = fetch as any): Promise<Doc> {
  const s: Doc | null = await db.collection('mcp_servers').findOne({ _id: id });
  if (!s) return { ok: false, error: 'unknown server' };
  if (s.authEnv && !process.env[s.authEnv]) return { ok: true, mock: true, tools: [], note: 'MOCK: the key for this server is not set yet' };
  const o = await open(s, f);
  if (!o.ok) return o;
  const t = await rpc(s, 'tools/list', {}, f, o.session);
  if (!t.ok) return t;
  const tools = (Array.isArray(t.result?.tools) ? t.result.tools : []).slice(0, 60).map((x: Doc) => ({ name: String(x.name ?? '').slice(0, 64), description: String(x.description ?? '').slice(0, 200), allowed: (s.allow ?? []).includes(x.name) }));
  return { ok: true, tools };
}

export async function mcpCall(db: any, id: string, tool: unknown, args: unknown, f: Fetcher = fetch as any): Promise<Doc> {
  const s: Doc | null = await db.collection('mcp_servers').findOne({ _id: id });
  if (!s || s.enabled === false) return { ok: false, error: 'server not found or switched off' };
  const name = String(tool ?? '');
  if (!(s.allow ?? []).includes(name)) { await brainAudit(db, 'mcp_call_blocked', id, `${name.slice(0, 40)} is not on the allowlist`); return { ok: false, error: `tool "${name.slice(0, 40)}" is not allowed for this server. Allow it in the Plugins panel first.` }; }
  if (classifyTool(name) === 'BLOCKED') { await brainAudit(db, 'risk_blocked', id, `mcp tool ${name.slice(0, 40)}: money or deletion`); return { ok: false, error: blockedMsg(`MCP tool "${name.slice(0, 40)}" (money or deletion)`) }; }
  const a = args && typeof args === 'object' && !Array.isArray(args) ? (args as Doc) : {};
  const ser = JSON.stringify(a);
  if (ser.length > 4000) return { ok: false, error: 'arguments too long' };
  const d = dlp(ser);
  if (!d.clean) { await brainAudit(db, 'mcp_call_blocked', id, `arguments withheld by DLP (${d.findings.join(', ')})`); return { ok: false, error: `arguments blocked by DLP (${d.findings.join(', ')})` }; }
  if (s.authEnv && !process.env[s.authEnv]) { await brainAudit(db, 'mcp_call', id, `${name} MOCK, no key`); return { ok: true, mock: true, text: 'MOCK: this server has no key yet, nothing was called.' }; }
  const day = new Date().toISOString().slice(0, 10);
  const c = await db.collection('web_conf').findOneAndUpdate({ _id: `count-mcp-${day}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  if (((c?.value ?? c)?.n ?? 1) > DAILY_CAP) return { ok: false, error: `daily MCP limit reached (${DAILY_CAP})` };
  const o = await open(s, f);
  if (!o.ok) { await brainAudit(db, 'mcp_call_failed', id, o.error); return o; }
  const r = await rpc(s, 'tools/call', { name, arguments: a }, f, o.session);
  if (!r.ok) { await brainAudit(db, 'mcp_call_failed', id, `${name}: ${r.error}`); return r; }
  const parts: string[] = (Array.isArray(r.result?.content) ? r.result.content : []).filter((x: Doc) => x?.type === 'text').map((x: Doc) => String(x.text ?? ''));
  const raw = parts.join('\n');
  const f2 = dlp(raw);
  await brainAudit(db, 'mcp_call', id, `${name}${f2.clean ? '' : ' (output withheld by DLP)'}`);
  return { ok: true, untrusted: true, text: f2.clean ? raw.slice(0, OUT_CHARS) : `[withheld by DLP: ${f2.findings.join(', ')}]`, truncated: raw.length > OUT_CHARS, isError: r.result?.isError === true };
}
