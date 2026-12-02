import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Prov { id: string; name: string; tier: 'free' | 'paid'; keyHelp: string; docs: string; optional: boolean; noKey: boolean; optedIn: boolean; connected: boolean; enabled: boolean; last4: string | null; state: string; dailyLimitUsd: number }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const call = async (url: string, body: Record<string, unknown>) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }); return { ok: r.ok, j: (await r.json().catch(() => ({}))) as any }; };
const STATE_TONE: Record<string, string> = { ready: 'var(--ok)', needs_connection: 'var(--warn)', disabled: 'var(--warn)', kill_switch: 'var(--danger)' };
const STATE_TEXT: Record<string, string> = { ready: 'READY', needs_connection: 'NEEDS CONNECTION', disabled: 'OFF OR KEY REFUSED', kill_switch: 'KILL SWITCH ON', opt_in_off: 'OPTION IS OFF' };
/** IMAGES: one ordered chain for image providers. Any provider can be a fallback; the user arranges the order and switches providers in or out. */
export function ImageChainPanel() {
  const [provs, setProvs] = useState<Prov[]>([]);
  // No client-side default order: the server always sends the chain (its own default comes from the capability records).
  const [savedChain, setSavedChain] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const r = await call('/api/companion', { action: 'media_state' });
    if (!r.ok) return;
    setProvs(r.j.providers ?? []);
    if (Array.isArray(r.j.chain) && r.j.chain.length) setSavedChain(r.j.chain.map(String));
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 20000); return () => clearInterval(t); }, [load]);

  const order = draft ?? savedChain.filter((id) => provs.some((p) => p.id === id));
  const byId = (id: string) => provs.find((p) => p.id === id);
  const dirty = draft !== null;
  const move = (i: number, d: number) => {
    const o = [...order]; const j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    setDraft(o);
  };
  const saveChain = async () => {
    setBusy('chain'); setErr('');
    const r = await call('/api/companion', { action: 'media_chain_save', order });
    setBusy('');
    if (!r.ok) { setErr(String(r.j.error ?? 'The order was not saved.')); return; }
    setDraft(null); await load();
  };
  const toggle = async (p: Prov) => {
    setBusy(p.id); setErr('');
    const r = await call('/api/companion', { action: 'media_option', id: p.id, on: !p.optedIn });
    setBusy('');
    if (!r.ok) setErr(String(r.j.error ?? 'Could not change this option.'));
    await load();
  };

  return (
    <>
      <div className="panel-header pb-1 font-orbitron text-[11px] tracking-widest text-[var(--primary)]">IMAGES</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-1.5">
        <div className="text-[var(--text-dim)]">Image requests walk this chain in your order: the first provider that answers makes the image, any failure moves to the next, and every try is listed on the result. Free steps cost $0. A paid step runs only because your approval card listed it with its price, and it must still fit its daily limit. A provider switched OFF is never used. Keys and daily limits live in the KEYS &amp; LIMITS tab and stay on the server, never shown again.</div>
        {err && <p role="alert" className="text-[11px] text-[var(--alert)]">{err}</p>}
        {order.map((id, i) => {
          const p = byId(id);
          if (!p) return null;
          return (
            <div key={id} className="flex flex-col gap-1.5 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[var(--primary)]">{i + 1}</span>
                <span className="flex-1 min-w-[140px]"><b className="text-[var(--text-main)]">{p.name}</b> . {p.tier.toUpperCase()}</span>
                <span style={{ color: STATE_TONE[p.state] ?? 'var(--warn)' }} className="text-[10px]">{STATE_TEXT[p.state] ?? p.state}{p.last4 ? ` . key ...${p.last4}` : ''}</span>
                <button type="button" role="switch" aria-checked={p.optedIn} className={`${btn} ${p.optedIn ? 'active' : ''}`} disabled={busy === p.id} onClick={() => void toggle(p)}>{p.optedIn ? 'IN CHAIN: ON' : 'IN CHAIN: OFF'}</button>
                <button type="button" className={btn} onClick={() => move(i, -1)}>UP</button>
                <button type="button" className={btn} onClick={() => move(i, 1)}>DOWN</button>
              </div>
              <div className="text-[10px] text-[var(--text-dim)]">{p.keyHelp}</div>
            </div>
          );
        })}
        <div className="flex items-center gap-2 flex-wrap">
          {dirty && <span className="text-[var(--accent)] text-[10px]">unsaved changes</span>}
          <span className="ml-auto" />
          <button type="button" className={btn} disabled={!dirty} onClick={() => setDraft(null)}>DISCARD</button>
          <button type="button" className={btn} disabled={!dirty || busy === 'chain'} onClick={() => void saveChain()}>SAVE</button>
        </div>
      </div>

      <div className="panel-header pb-1 font-orbitron text-[11px] tracking-widest text-[var(--primary)]">VIDEO</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-1.5">
        <div className="flex items-center gap-2 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] text-[var(--text-dim)]">
          <b className="text-[var(--text-main)]">Video</b><span className="flex-1" /><span style={{ color: '#8aa' }}>PLANNED . not available yet . its providers get the same chain section when it lands</span>
        </div>
      </div>
    </>
  );
}
