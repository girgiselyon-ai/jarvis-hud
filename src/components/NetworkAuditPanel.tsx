/** AUDIT: the network audit feed, its own tab after ORDER (review request). */
import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

type Row = { at: string; type: string; target: string; detail: string };

export function NetworkAuditPanel() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network', { headers: authHeaders() });
      if (!r.ok) { setRows([]); return; }
      const j = (await r.json()) as { audit?: Row[] };
      setRows(j.audit ?? []);
    } catch {
      setRows([]);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Every network decision JARVIS made: brain switches, ladder skips, blocked calls, media jobs.</span>
        <button type="button" className="hud-btn font-mono-tech text-[10px] px-2 py-0.5" onClick={() => void load()}>REFRESH</button>
      </div>
      <div className="max-h-[50vh] overflow-y-auto flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">
        {rows === null && <span>loading...</span>}
        {rows !== null && rows.length === 0 && <span>No network activity yet.</span>}
        {(rows ?? []).map((a, i) => (
          <span key={i}>{a.at.slice(5, 16).replace('T', ' ')} {a.type} {a.target} {a.detail}</span>
        ))}
      </div>
    </div>
  );
}
