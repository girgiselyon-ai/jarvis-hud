import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Prov { id: string; name: string; registry?: boolean; baseUrl?: string; model?: string; state: string; local?: boolean }

const input = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';

/** CUSTOM PROVIDERS: the user's own OpenAI-compatible services. Keys for them are saved in KEYS & LIMITS; their place in the fallback order is set in ORDER. */
export function CustomProvidersPanel() {
  const [provs, setProvs] = useState<Prov[]>([]);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ name: '', baseUrl: '', model: '' });
  const [testMsg, setTestMsg] = useState<Record<string, string>>({});
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error ?? 'request refused'); return false; }
    setErr('');
    setProvs(j.providers ?? []);
    return true;
  };
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network', { headers: authHeaders() });
      const j = await r.json();
      if (r.ok) setProvs(j.providers ?? []);
    } catch { /* keep the last good list */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const testLocal = async (p: Prov) => {
    setTestMsg((m) => ({ ...m, [p.id]: 'testing from this browser...' }));
    let ok = false;
    let detail = '';
    try {
      const r = await fetch(`${String(p.baseUrl).replace(/\/+$/, '')}/models`, { signal: AbortSignal.timeout(8000) });
      ok = r.ok;
      detail = r.ok ? 'endpoint answered' : `HTTP ${r.status}`;
    } catch (e) {
      detail = (e instanceof Error ? e.message : 'unreachable').slice(0, 80);
    }
    setTestMsg((m) => ({ ...m, [p.id]: ok ? `REACHABLE (${detail})` : `UNREACHABLE (${detail}). Ollama: OLLAMA_ORIGINS="${location.origin}" ollama serve - LM Studio: enable CORS.` }));
    await post({ action: 'local_check', provider: p.id, ok, detail });
  };
  const regs = provs.filter((p) => p.registry);
  return (
    <div className="font-mono-tech text-[11px] flex flex-col gap-1.5">
      <div className="text-[var(--text-dim)]">Your own services with an OpenAI-style /chat/completions endpoint. A custom provider is a chat brain: it joins the fallback order in the ORDER tab, and its key (when it needs one) is saved in KEYS &amp; LIMITS. Image and video providers cannot be custom yet - those chains are built in.</div>
      {err && <p role="alert" className="text-[11px] text-[var(--alert)]">{err}</p>}
      {regs.map((p) => (
        <div key={p.id} className="flex flex-col gap-1 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
          <div className="flex items-center gap-2">
            <span className="flex-1 min-w-0 truncate">{p.name} . {p.model} . {p.baseUrl}{p.local ? ' . LOCAL (browser-direct)' : ''}</span>
            {p.local && <button type="button" className={btn} onClick={() => void testLocal(p)}>TEST</button>}
            <button type="button" className={btn} onClick={() => { if (window.confirm(`Remove ${p.name} and its saved key?`)) void post({ action: 'registry_remove', provider: p.id }); }}>REMOVE</button>
          </div>
          {testMsg[p.id] && <span className="text-[10px] text-[var(--accent)]">{testMsg[p.id]}</span>}
        </div>
      ))}
      {!regs.length && <div className="text-[var(--text-dim)]">No custom providers yet. Any service with an OpenAI-style /chat/completions endpoint works: https for cloud services (add its key in KEYS &amp; LIMITS, then verify it); http allowed for local ones like Ollama (http://localhost:11434/v1) or LM Studio (http://localhost:1234/v1) - no key needed, calls go browser-direct from your machine, and the cloud skips them (logged) because it cannot reach them.</div>}
      <form
        className="flex flex-wrap gap-2 items-center"
        onSubmit={(e) => {
          e.preventDefault();
          void post({ action: 'registry_add', ...f }).then((ok) => ok && setF({ name: '', baseUrl: '', model: '' }));
        }}
      >
        <input className={`${input} w-32`} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className={`${input} flex-1 min-w-[200px]`} placeholder="Base URL, e.g. https://api.example.com/v1" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} />
        <input className={`${input} w-36`} placeholder="Model id" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} />
        <button type="submit" className={btn}>ADD</button>
      </form>
      <div className="text-[10px] text-[var(--text-dim)]">New providers start disabled. Cloud providers need a key (KEYS &amp; LIMITS) before they can run; local ones need no key - enable them and TEST from here. All providers obey the kill switch, limits and approval rules.</div>
    </div>
  );
}
