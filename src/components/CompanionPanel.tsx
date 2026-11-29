import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Dev { id: string; name: string; lastSeen: string | null; revoked: boolean }
interface Cmd { id: string; deviceId: string; type: string; args: Record<string, string>; status: string; approvedUntil: string | null; result: string | null }

const input = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';

export function CompanionPanel() {
  const [devices, setDevices] = useState<Dev[]>([]);
  const [cmds, setCmds] = useState<Cmd[]>([]);
  const [types, setTypes] = useState<Record<string, string>>({});
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ deviceId: '', type: 'ping', text: '', url: '' });

  const apply = (j: any) => {
    setDevices(j.devices ?? []);
    setCmds(j.commands ?? []);
    setTypes(j.whitelist ?? {});
  };
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error ?? 'refused'); return null; }
    setErr('');
    if (j.devices) apply(j);
    return j;
  };
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/companion', { headers: authHeaders() });
      if (!r.ok) throw new Error();
      apply(await r.json());
    } catch { setErr('companion link unavailable'); }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((Date.parse(code.expiresAt) - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setCode(null);
    }, 1000);
    return () => clearInterval(t);
  }, [code]);

  const active = devices.filter((d) => !d.revoked);
  const dev = f.deviceId || active[0]?.id || '';
  const queue = async () => {
    const args = f.type === 'notify' ? { text: f.text } : f.type === 'open_url' ? { url: f.url } : {};
    await post({ action: 'queue', deviceId: dev, type: f.type, args });
  };
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? id;
  const secs = (c: Cmd) => (c.approvedUntil ? Math.max(0, Math.round((Date.parse(c.approvedUntil) - Date.now()) / 1000)) : 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">13 // DEVICE COMPANION</span>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">outbound only . nothing runs without your APPROVE . 4 whitelisted commands</span>
        </div>
        {err && <div className="font-mono-tech text-[11px] text-[var(--danger,#ff5a5a)]">{err}</div>}
        <div className="flex items-center gap-3 flex-wrap font-mono-tech text-xs">
          <button className={btn} onClick={async () => { const j = await post({ action: 'pair_code' }); if (j) { setCode(j); setLeft(600); } }}>PAIR NEW DEVICE</button>
          {code && (
            <span>
              CODE <b className="text-[var(--primary)] tracking-[0.3em] text-sm">{code.code}</b> . expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} . single use
            </span>
          )}
        </div>
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">
          On the PC: <code>node jarvis-companion.mjs --url {typeof location !== 'undefined' ? location.origin : ''} --code CODE</code> (file is in the repo under companion/). Whitelist: {Object.keys(types).join(', ')}.
        </div>
        <div className="flex flex-col gap-1.5">
          {devices.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">no devices paired</div>}
          {devices.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
              <span>{d.name} . {d.revoked ? 'REVOKED' : d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 30000 ? 'ONLINE' : 'OFFLINE'}</span>
              {!d.revoked && <button className={btn} onClick={() => void post({ action: 'revoke', id: d.id })}>REVOKE</button>}
            </div>
          ))}
        </div>
      </div>

      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="panel-header pb-2"><span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">COMMANDS</span></div>
        <div className="flex gap-2 flex-wrap items-center">
          <select className={input} value={dev} onChange={(e) => setF({ ...f, deviceId: e.target.value })}>
            {active.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className={input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
            {Object.keys(types).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {f.type === 'notify' && <input className={input} maxLength={120} placeholder="text (max 120)" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />}
          {f.type === 'open_url' && <input className={input} placeholder="https://..." value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />}
          <button className={btn} disabled={!dev} onClick={() => void queue()}>REQUEST</button>
        </div>
        <div className="flex flex-col gap-1.5">
          {cmds.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">no commands yet</div>}
          {cmds.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
              <span>
                {c.type} {c.args?.text ?? c.args?.url ?? ''} {'->'} {name(c.deviceId)} . <b>{c.status.toUpperCase()}</b>
                {c.status === 'approved' ? ` (${secs(c)}s left)` : ''}
                {c.result ? ` . ${c.result.slice(0, 120)}` : ''}
              </span>
              {c.status === 'pending_approval' && (
                <span className="flex gap-1.5">
                  <button className={btn} onClick={() => void post({ action: 'approve', id: c.id })}>APPROVE</button>
                  <button className={btn} onClick={() => void post({ action: 'reject', id: c.id })}>REJECT</button>
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
