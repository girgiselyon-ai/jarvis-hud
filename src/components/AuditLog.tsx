import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Entry { at: string; type: string; target: string; detail: string }
const CATS: Array<{ id: string; label: string; types: string }> = [
  { id: 'all', label: 'ALL', types: '' },
  { id: 'brain', label: 'BRAIN', types: 'brain_,mock_reply,ladder_,dispatch_,provider_' },
  { id: 'approvals', label: 'APPROVALS', types: 'approval_' },
  { id: 'device', label: 'DEVICE', types: 'device_' },
  { id: 'files', label: 'FILES . DRIVE', types: 'drive_,artifact_' },
  { id: 'settings', label: 'SETTINGS', types: 'settings_,network_,quiet_,registry_,credential_' },
  { id: 'agents', label: 'AGENT ACTIONS', types: 'run_,gh_,mcp_,knowledge_,wiki_,core_,vision_,drive_auto,drive_model_read,risk_' },
  { id: 'work', label: 'TASKS . AGENTS', types: 'task_,routine_,agent_' },
];
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const cairo = (iso: string): string => {
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const g = (t: string): string => p.find((x) => x.type === t)?.value ?? '';
    return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
  } catch { return iso.slice(0, 16).replace('T', ' '); }
};
const csvCell = (v: string): string => `"${v.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;

const save = (name: string, mime: string, text: string): void => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

/** Everything the server records about JARVIS: brain calls, fallbacks, mock replies, approvals, device, files and Drive, settings. */
export function AuditLog() {
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(100);
  const [rows, setRows] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [kept, setKept] = useState(0);
  const [err, setErr] = useState('');

  const url = useCallback((lim: number) => {
    const p = new URLSearchParams({ audit: '1', limit: String(lim), q, types: CATS.find((c) => c.id === cat)?.types ?? '' });
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return `/api/network?${p}`;
  }, [cat, q, from, to]);
  const load = useCallback(async () => {
    try {
      const r = await fetch(url(limit), { headers: authHeaders() });
      if (!r.ok) throw new Error();
      const j = await r.json();
      setRows(j.entries ?? []); setTotal(j.total ?? 0); setKept(j.kept ?? 0); setErr('');
    } catch { setErr('audit log unavailable'); }
  }, [url, limit]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);

  const exportAll = async (kind: 'json' | 'csv') => {
    const r = await fetch(url(5000), { headers: authHeaders() });
    if (!r.ok) { setErr('export failed'); return; }
    const all: Entry[] = (await r.json()).entries ?? [];
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'json') save(`jarvis-audit-${stamp}.json`, 'application/json', JSON.stringify(all, null, 2));
    else save(`jarvis-audit-${stamp}.csv`, 'text/csv', ['time_utc,time_egypt,type,target,detail', ...all.map((e) => [e.at, cairo(e.at), e.type, e.target, e.detail].map(csvCell).join(','))].join('\n'));
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2 lg:col-span-2">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">AUDIT LOG . EVERYTHING JARVIS DID</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{total} match . last {kept} kept . times in Egypt time . no secrets are stored or shown</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {CATS.map((c) => <button key={c.id} className={btn + (cat === c.id ? ' !border-[var(--primary)] !text-[var(--text-main)]' : '')} onClick={() => { setCat(c.id); setLimit(100); }}>{c.label}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px]">
        <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(100); }} placeholder="Search type, target or detail" aria-label="Search audit" className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1 outline-none min-w-[200px] flex-1" />
        <label className="flex items-center gap-1 text-[var(--text-dim)]">from <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-1.5 py-0.5" /></label>
        <label className="flex items-center gap-1 text-[var(--text-dim)]">to <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-1.5 py-0.5" /></label>
        <button className={btn} onClick={() => void exportAll('json')}>EXPORT JSON</button>
        <button className={btn} onClick={() => void exportAll('csv')}>EXPORT CSV</button>
      </div>
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}
      <div className="flex flex-col gap-0.5 max-h-[420px] overflow-auto font-mono-tech text-[11px]">
        {rows.length === 0 && <div className="text-[var(--text-dim)]">no matching entries.</div>}
        {rows.map((e, i) => (
          <div key={i} className="grid grid-cols-[110px_190px_1fr] gap-2 border-b border-[rgba(var(--primary-rgb),0.08)] py-0.5">
            <span className="text-[var(--text-dim)]">{cairo(e.at)}</span>
            <span className="text-[var(--primary)] truncate">{e.type}</span>
            <span className="break-words">{e.target}{e.detail ? ` . ${e.detail}` : ''}</span>
          </div>
        ))}
      </div>
      {rows.length < total && <button className={btn + ' self-start'} onClick={() => setLimit(limit + 200)}>LOAD MORE</button>}
    </div>
  );
}
