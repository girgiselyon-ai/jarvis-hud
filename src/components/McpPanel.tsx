import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Server { id: string; name: string; url: string; allow: string[]; enabled: boolean; keyed: boolean; mode: string }
interface Tool { name: string; description: string; allowed: boolean }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';

export function McpPanel() {
  const [servers, setServers] = useState<Server[]>([]);
  const [f, setF] = useState({ id: '', name: '', url: '', authEnv: '' });
  const [msg, setMsg] = useState('');
  const [tools, setTools] = useState<Record<string, Tool[]>>({});
  const [pick, setPick] = useState<Record<string, string[]>>({});
  const refresh = async () => { const { j } = await post({ action: 'mcp_list' }); if (Array.isArray(j.servers)) setServers(j.servers); };
  useEffect(() => { void refresh(); }, []);
  const add = async () => { const { ok, j } = await post({ action: 'mcp_save', ...f }); setMsg(ok ? 'Saved. Its allowlist is empty: load its tools and allow the ones you want.' : String(j.error ?? 'refused')); if (ok) { setF({ id: '', name: '', url: '', authEnv: '' }); await refresh(); } };
  const load = async (id: string) => { const { ok, j } = await post({ action: 'mcp_tools', id }); if (!ok) { setMsg(String(j.error ?? 'failed')); return; } setTools((t) => ({ ...t, [id]: j.tools ?? [] })); setPick((p) => ({ ...p, [id]: (j.tools ?? []).filter((x: Tool) => x.allowed).map((x: Tool) => x.name) })); if (j.note) setMsg(String(j.note)); };
  const save = async (id: string) => { const { ok, j } = await post({ action: 'mcp_allow', id, tools: pick[id] ?? [] }); setMsg(ok ? 'Allowlist saved (audited).' : String(j.error ?? 'failed')); await refresh(); };
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">13 // MCP SERVERS (REMOTE ONLY)</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">https servers . key lives in a server variable . no tool runs until you allow it . output is untrusted text</span>
      </div>
      <div className="flex gap-2 flex-wrap">
        <input className={box} placeholder="id (context7)" value={f.id} onChange={(e) => setF({ ...f, id: e.target.value })} />
        <input className={box} placeholder="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className={`${box} min-w-[240px]`} placeholder="https://server/mcp" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
        <input className={box} placeholder="KEY_VARIABLE_NAME (optional)" value={f.authEnv} onChange={(e) => setF({ ...f, authEnv: e.target.value })} />
        <button className="hud-btn px-3 py-1 font-orbitron text-[10px] tracking-widest" onClick={add}>ADD SERVER</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {servers.map((s) => (
        <div key={s.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5">
          <div className="flex justify-between flex-wrap gap-2 font-mono-tech text-xs">
            <span className="text-[var(--text-main)]">{s.name} . {s.url}</span>
            <span className="text-[var(--primary)]">{s.mode.toUpperCase()} . {s.allow.length} tool(s) allowed</span>
          </div>
          <div className="flex gap-2">
            <button className="hud-btn px-2 py-1 text-[10px]" onClick={() => load(s.id)}>LOAD TOOLS</button>
            <button className="hud-btn px-2 py-1 text-[10px]" onClick={async () => { if (!window.confirm('Remove this tool server? JARVIS stops seeing its tools.')) return; await post({ action: 'mcp_remove', id: s.id }); await refresh(); }}>REMOVE</button>
          </div>
          {(tools[s.id] ?? []).map((t) => (
            <label key={t.name} className="flex gap-2 items-start font-mono-tech text-[11px] text-[var(--text-dim)]">
              <input type="checkbox" checked={(pick[s.id] ?? []).includes(t.name)} onChange={(e) => setPick((p) => ({ ...p, [s.id]: e.target.checked ? [...(p[s.id] ?? []), t.name] : (p[s.id] ?? []).filter((x) => x !== t.name) }))} />
              <span><b className="text-[var(--text-main)]">{t.name}</b> {t.description}</span>
            </label>
          ))}
          {tools[s.id] && <button className="hud-btn px-2 py-1 text-[10px] self-start" onClick={() => save(s.id)}>SAVE ALLOWLIST</button>}
        </div>
      ))}
    </div>
  );
}
