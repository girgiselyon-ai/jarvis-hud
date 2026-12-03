import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const col = (s: string) => (s === 'green' || s === 'ok' ? 'var(--ok)' : s === 'red' || s === 'LIMITED' || s === 'NEEDS BILLING' ? 'var(--danger)' : s === 'FLAKY' ? 'var(--warn)' : '#8aa');
const riskCol: Record<string, string> = { READ: 'var(--ok)', WRITE: 'var(--warn)' };
const fmt = (n: number | null) => (n === null ? '?' : n.toLocaleString('en-US'));

export function HealthPanel() {
  const [lim, setLim] = useState<any>(null);
  const [risk, setRisk] = useState<any[]>([]);
  const [smoke, setSmoke] = useState<any>(null);
  const [net, setNet] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = async () => {
    const a = await post({ action: 'limits_get' }); if (a.ok) { setLim(a.j); if (a.j.smoke) setSmoke((s: any) => s ?? a.j.smoke); }
    const b = await post({ action: 'risk_get' }); if (b.ok) setRisk(b.j.table ?? []);
    try { const r = await fetch('/api/network', { headers: authHeaders() }); if (r.ok) setNet(await r.json()); } catch { /* keep last */ }
  };
  useEffect(() => { void load(); }, []);
  const run = async () => { setBusy(true); setMsg(''); const { ok, j } = await post({ action: 'smoke_run' }); setBusy(false); if (ok) { setSmoke(j); void load(); } else setMsg(String(j.error ?? 'smoke test failed')); };
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">HEALTH . FREE LIMITS . SMOKE TEST . RISK LEVELS</span>
        <button className={btn} onClick={() => void load()}>REFRESH</button>
      </div>

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">PROVIDER LIMITS TODAY - EVERY ENABLED PROVIDER {lim ? `(${lim.day}, UTC)` : ''}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {(lim?.providers ?? []).map((p: any) => (
          <div key={p.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded p-2 font-mono-tech text-[11px]">
            <div className="flex justify-between"><b className="text-[var(--text-main)]">{p.label}</b><span style={{ color: col(p.state) }}>{p.state.toUpperCase()}</span></div>
            <div className="text-[var(--text-dim)]">{p.role}</div>
            <div>requests today: {p.today}{p.errors429 ? ` . ${p.errors429} hit the limit (429)` : ''}{p.otherErrors ? ` . ${p.otherErrors} other errors` : ''}</div>
            {p.reqLeft !== null && <div>requests left: {fmt(p.reqLeft)} / {fmt(p.reqLimit)}{p.reset ? ` . resets in ${p.reset}` : ''}</div>}
            {p.tokLeft !== null && <div>tokens left: {fmt(p.tokLeft)} / {fmt(p.tokLimit)}</div>}
            {p.reqLeft === null && p.tokLeft === null && <div className="text-[var(--text-dim)]">remaining quota: not provided by {p.label}{p.today ? '' : ' (no call yet today)'}</div>}
            <div className="text-[10px] text-[var(--text-dim)]">{p.note}</div>
          </div>
        ))}
      </div>
      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">RELIABILITY (7 DAYS, UTC, counted by JARVIS)</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-0.5">
        {(lim?.reliability?.rows ?? []).length === 0 && <div className="text-[var(--text-dim)]">No provider calls counted in the last 7 days yet.</div>}
        {(lim?.reliability?.rows ?? []).map((r: any) => (
          <div key={r.id} className="flex gap-2 flex-wrap">
            <span className="w-52 shrink-0">{r.label}</span>
            <span style={{ color: col(r.state) }}>{r.state.toUpperCase()}</span>
            <span className="text-[var(--text-dim)]">calls {r.calls} . answered {r.successPct}%{r.limited ? ` . hit the limit ${r.limited}x` : ''}{r.errors ? ` . ${r.errors} other errors` : ''}{r.lastStatus ? ` . last status ${r.lastStatus}` : ''}</span>
          </div>
        ))}
      </div>

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">PROVIDERS (24H)</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-0.5">
        {(net?.providers ?? []).map((p: any) => (
          <div key={p.id} className="flex gap-2 flex-wrap">
            <span className="w-52 shrink-0">{p.name}{p.local ? ' (local)' : ''}</span>
            <span style={{ color: p.state === 'ready' ? 'var(--ok)' : p.state === 'credential_failed' ? 'var(--danger)' : '#8aa' }}>{String(p.state).toUpperCase().replace(/_/g, ' ')}</span>
            <span className="text-[var(--text-dim)]">ok {p.health?.ok24h ?? 0} . failed {p.health?.fail24h ?? 0}{p.health?.lastError ? ` . last error: ${String(p.health.lastError.detail).slice(0, 60)}` : ''}</span>
          </div>
        ))}
        {!net && <div className="text-[var(--text-dim)]">loading providers...</div>}
      </div>

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">AUTOMATIC SWITCHES (latest)</div>
      <div className="font-mono-tech text-[11px] max-h-28 overflow-auto">
        {(lim?.switches ?? []).length === 0 && <div className="text-[var(--text-dim)]">No switch recorded yet. When a brain is out or limited, JARVIS moves to the next one and it appears here.</div>}
        {(lim?.switches ?? []).map((s: any, i: number) => <div key={i}><span className="text-[var(--text-dim)]">{new Date(s.at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo' })}</span> {s.from}: {s.why}</div>)}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">SMOKE TEST (run after each deploy)</span>
        <button className={`${btn} ${busy ? 'opacity-60' : ''}`} disabled={busy} onClick={() => void run()}>{busy ? 'TESTING...' : 'RUN SMOKE TEST'}</button>
        {smoke && <span className="font-orbitron text-[11px] tracking-widest" style={{ color: col(smoke.overall) }}>{String(smoke.overall).toUpperCase()}</span>}
        {msg && <span className="text-[var(--alert)] font-mono-tech text-[11px]">{msg}</span>}
      </div>
      {smoke && (
        <div className="font-mono-tech text-[11px] flex flex-col gap-0.5">
          <div className="text-[var(--text-dim)]">{new Date(smoke.at).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} Cairo . real tiny calls, no user data</div>
          {(smoke.checks ?? []).map((c: any) => (
            <div key={c.id} className="flex gap-2"><span style={{ color: col(c.status) }}>{c.status === 'green' ? 'GREEN' : c.status === 'red' ? 'RED  ' : 'SKIP '}</span><span className="w-52 shrink-0">{c.label}</span><span className="text-[var(--text-dim)]">{c.detail} . {c.ms}ms</span></div>
          ))}
        </div>
      )}

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">APPROVAL RISK LEVELS</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-1">
        {risk.map((r, i) => (
          <div key={i} className="flex gap-2"><span className="w-16 shrink-0 font-bold" style={{ color: riskCol[r.risk] }}>{r.risk}</span><span><span className="text-[var(--text-main)]">{r.what}.</span> <span className="text-[var(--text-dim)]">{r.how}</span></span></div>
        ))}
      </div>
    </div>
  );
}
