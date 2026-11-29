import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Prov {
  id: string;
  name: string;
  category: string;
  credential: { last4: string; status: string } | null;
  policy: Record<string, unknown> & { enabled: boolean; mode: string };
  health?: { lastOk: string | null; ok24h: number; fail24h: number; lastError: { detail: string } | null };
  state: string;
}

const LABEL: Record<string, string> = {
  mock_ready: 'MOCK READY',
  mock_disabled: 'OFF . MOCK',
  no_credential: 'NO KEY',
  disabled: 'OFF',
  credential_failed: 'KEY FAILED',
  ready: 'LIVE READY',
};
const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

export function ProvidersCard() {
  const [provs, setProvs] = useState<Prov[]>([]);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState('');
  const [killed, setKilled] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network', { headers: authHeaders() });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      setProvs(j.providers);
      setKilled(!!j.global?.killSwitch?.active);
      setErr('');
    } catch {
      setErr('gateway unreachable');
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [load]);

  const post = (body: Record<string, unknown>) =>
    fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  const dirty = Object.keys(draft).length > 0;
  const save = async () => {
    for (const id of Object.keys(draft)) {
      const p = provs.find((x) => x.id === id);
      if (p) await post({ action: 'set_provider', provider: id, ...p.policy, enabled: draft[id] });
    }
    await post({ action: 'log_settings_save', scope: 'network', detail: `home toggles:${Object.keys(draft).join('+')}` });
    setDraft({});
    await load();
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">03 // PROVIDERS</span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">
          {err || (killed ? 'KILL SWITCH ACTIVE' : `${provs.filter((p) => (p.id in draft ? draft[p.id] : p.policy.enabled)).length}/${provs.length} ENABLED`)}
        </span>
      </div>
      <div className="flex flex-col gap-2 font-mono-tech text-xs">
        {provs.map((p) => {
          const on = p.id in draft ? draft[p.id] : p.policy.enabled;
          const h = p.health;
          return (
            <div key={p.id} className="flex items-center justify-between bg-black/30 px-2.5 py-2 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold tracking-wider ${on ? 'text-[var(--text-main)]' : 'text-[var(--text-dim)]'}`}>{p.name}</span>
                <span className="text-[10px] text-[var(--text-dim)] truncate">
                  {p.category} // {LABEL[p.state] ?? p.state} // {p.policy.mode === 'mock' ? 'MOCK' : 'LIVE'}
                  {p.credential ? ` // key ...${p.credential.last4}` : ''}
                </span>
                <span className="text-[10px] text-[var(--text-dim)] truncate">
                  last ok {ago(h?.lastOk)} // 24h {h?.ok24h ?? 0} ok / {h?.fail24h ?? 0} fail
                </span>
              </div>
              <button
                type="button"
                aria-label={`Toggle ${p.name}`}
                aria-pressed={on}
                className={`sys-switch ${on ? 'on' : ''}`}
                onClick={() => setDraft((d) => (on === p.policy.enabled && !(p.id in d) ? { ...d, [p.id]: !on } : Object.fromEntries(Object.entries(d).filter(([k]) => k !== p.id))))}
              />
            </div>
          );
        })}
        {!provs.length && !err && <span className="text-[var(--text-dim)]">loading...</span>}
      </div>
      <div className="flex items-center gap-2 font-mono-tech text-[10px] tracking-widest">
        {dirty && <span className="text-[var(--accent)]">unsaved changes</span>}
        <span className="ml-auto" />
        <button type="button" disabled={!dirty} onClick={() => setDraft({})} className="hud-btn px-2.5 py-1 disabled:opacity-40">DISCARD</button>
        <button type="button" disabled={!dirty} onClick={() => void save()} className="hud-btn px-2.5 py-1 disabled:opacity-40">SAVE</button>
      </div>
    </div>
  );
}
