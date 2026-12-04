// Inbound hooks and incidents, read from the audit trail: every delivery with its state and reason, and every
// incident with how many times it happened. Closing an incident is the owner's act and needs a confirm.
import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const STATE_COL: Record<string, string> = { accepted: 'var(--ok)', rejected: 'var(--danger)', dead: 'var(--warn)' };
const SEV_COL: Record<string, string> = { low: '#8aa', medium: 'var(--warn)', high: 'var(--danger)' };

const when = (iso: string) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) : 'unknown');

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && j.ok !== false, error: String(j.error ?? (r.ok ? '' : `HTTP ${r.status}`)), rows: (j.rows ?? []) as any[] };
}

export function HooksPanel() {
  const [hooks, setHooks] = useState<any[]>([]);
  const [incs, setIncs] = useState<any[]>([]);
  const [openOnly, setOpenOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setBusy(true); setErr('');
    try {
      const h = await post({ action: 'hook_list', limit: 40 });
      const i = await post({ action: 'incident_list', openOnly });
      if (!h.ok) setErr(h.error || 'the deliveries could not be read');
      if (!i.ok) setErr(i.error || 'the incidents could not be read');
      setHooks(h.rows); setIncs(i.rows);
    } catch { setErr('the server could not be reached. Nothing was read.'); }
    setBusy(false);
  }, [openOnly]);

  useEffect(() => { void load(); }, [load]);

  const close = async (id: string) => {
    setMsg('');
    const r = await post({ action: 'incident_close', id, note, confirm: true });
    if (!r.ok) { setErr(r.error || 'the incident was not closed'); return; }
    setMsg('incident closed and recorded');
    setNote('');
    await load();
  };

  const counts = hooks.reduce<Record<string, number>>((a, h) => { const k = String(h.state ?? 'unknown'); a[k] = (a[k] ?? 0) + 1; return a; }, {});

  return (
    <div className="flex flex-col gap-3 font-mono-tech text-[11px]">
      <div className="text-[var(--text-dim)] leading-relaxed">
        A delivery from GitHub is trusted only when its signature matches the secret set on the deployment. A bad signature,
        a missing secret or an unreadable body is recorded here with its reason and opens an incident. Nothing runs from an
        untrusted delivery, and a failed one waits in this list instead of being retried blindly.
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <button className={`${btn} ${busy ? 'opacity-60' : ''}`} disabled={busy} onClick={() => void load()}>{busy ? 'READING...' : 'REFRESH'}</button>
        <label className="flex items-center gap-1.5 text-[10px]">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> open incidents only
        </label>
        <span className="font-orbitron text-[10px] tracking-widest" data-testid="hook-counts">
          {['accepted', 'rejected', 'dead'].map((s) => <span key={s} className="ml-2" style={{ color: STATE_COL[s] }}>{s.toUpperCase()} {counts[s] ?? 0}</span>)}
        </span>
      </div>
      {err && <div className="text-[var(--alert)]">{err}</div>}
      {msg && <div style={{ color: 'var(--ok)' }}>{msg}</div>}

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">DELIVERIES</div>
      {!hooks.length && <div className="text-[var(--text-dim)]">No deliveries recorded yet. Until the webhook secret is set on the deployment, every delivery is recorded as dead with that reason.</div>}
      {hooks.map((h) => (
        <div key={h.id} className="border rounded p-2 leading-relaxed" style={{ borderColor: (STATE_COL[h.state] ?? '#8aa') + '66' }}>
          <div className="flex justify-between gap-2">
            <b>{h.event || 'unknown event'}{h.delivery ? ` . ${h.delivery}` : ''}</b>
            <span className="shrink-0" style={{ color: STATE_COL[h.state] ?? '#8aa' }}>{String(h.state ?? '').toUpperCase()}</span>
          </div>
          {h.action && <div><span className="text-[var(--text-dim)]">ACTION </span>{h.action}</div>}
          {h.reason && <div><span className="text-[var(--text-dim)]">REASON </span>{h.reason}</div>}
          <div className="text-[var(--text-dim)]">{when(h.at)} Cairo</div>
        </div>
      ))}

      <div className="font-orbitron text-[10px] tracking-widest text-[var(--text-dim)]">INCIDENTS</div>
      {!incs.length && <div className="text-[var(--text-dim)]">{openOnly ? 'No open incidents.' : 'No incidents recorded.'}</div>}
      {incs.map((i) => (
        <div key={i.id} className="border rounded p-2 leading-relaxed" style={{ borderColor: (SEV_COL[i.severity] ?? '#8aa') + '66' }}>
          <div className="flex justify-between gap-2">
            <b>{i.kind}</b>
            <span className="shrink-0" style={{ color: SEV_COL[i.severity] ?? '#8aa' }}>{String(i.severity ?? '').toUpperCase()} . {i.status === 'open' ? `OPEN x${i.count}` : 'CLOSED'}</span>
          </div>
          <div>{i.summary}</div>
          <div><span className="text-[var(--text-dim)]">DIAGNOSIS </span>{i.diagnosis}</div>
          <div className="text-[var(--text-dim)]">last {when(i.lastAt)} Cairo{i.closedAt ? ` . closed ${when(i.closedAt)}` : ''}{i.note ? ` . ${i.note}` : ''}</div>
          {i.status === 'open' && (
            <div className="flex items-center gap-2 mt-1">
              <input className="flex-1 bg-transparent border border-[rgba(var(--primary-rgb),0.3)] rounded px-2 py-1" placeholder="what you did about it" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className={btn} onClick={() => void close(i.id)}>CLOSE</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
