import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

/**
 * Usage screen: what JARVIS used, per provider and per account, what is left, and where it went.
 * Only provider-reported numbers appear in the real view (api/_lib/usage.ts records only what a
 * provider's response actually carried). The mock sample stays until stage 8, labelled MOCK everywhere.
 */
const btn = 'hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const DAY = 24 * 60 * 60 * 1000;
interface Row { account: string; provider: string; tokensIn: number; tokensOut: number; costUsd: number | null; costReported: boolean; quota: number | null; feature: string; project: string; at: number }
const NOW = Date.UTC(2026, 10, 30, 12);
const SAMPLE: Row[] = [
  { account: 'your Google account', provider: 'GOOGLE', tokensIn: 182_400, tokensOut: 41_200, costUsd: 0, costReported: true, quota: 1_000_000, feature: 'CHAT', project: 'general', at: NOW - 2 * 3600_000 },
  { account: 'your Google account', provider: 'GOOGLE', tokensIn: 12_000, tokensOut: 3_000, costUsd: 0, costReported: true, quota: 1_000_000, feature: 'FILES & DRIVE', project: 'jarvis-hud', at: NOW - 26 * 3600_000 },
  { account: 'ChatGPT Plus', provider: 'OPENAI', tokensIn: 240_000, tokensOut: 96_000, costUsd: 0.42, costReported: true, quota: 500_000, feature: 'CHAT', project: 'jarvis-hud', at: NOW - 5 * 3600_000 },
  { account: 'ChatGPT Plus', provider: 'OPENAI', tokensIn: 0, tokensOut: 0, costUsd: 0.0336, costReported: true, quota: 500_000, feature: 'IMAGES', project: 'jarvis-hud', at: NOW - 9 * 3600_000 },
  { account: 'Claude Pro', provider: 'ANTHROPIC', tokensIn: 96_000, tokensOut: 38_000, costUsd: 0.18, costReported: true, quota: null, feature: 'CODE', project: 'jarvis-hud', at: NOW - 3 * DAY },
  { account: 'Claude Pro', provider: 'ANTHROPIC', tokensIn: 40_000, tokensOut: 9_000, costUsd: 0.05, costReported: true, quota: null, feature: 'CHAT', project: 'general', at: NOW - 9 * DAY },
];
const fmt = (n: number) => n.toLocaleString('en-US');
const money = (n: number) => `$${n.toFixed(4)}`;

export function UsagePanel() {
  const [sample, setSample] = useState(false);
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'custom'>('7d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [realRows, setRealRows] = useState<Row[] | null>(null);
  const now = sample ? NOW : Date.now();
  const span = range === 'today' ? [now - DAY, now] : range === '7d' ? [now - 7 * DAY, now] : range === '30d' ? [now - 30 * DAY, now] : [Date.parse(from || '2026-11-01'), Date.parse(to || '2026-11-30') + DAY];

  useEffect(() => {
    if (sample) return;
    let live = true;
    (async () => {
      try {
        const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'usage_get', from: span[0], to: span[1] }) });
        const j: any = await r.json().catch(() => ({}));
        if (live) setRealRows(Array.isArray(j.rows) ? j.rows.map((x: any) => ({ ...x, quota: null })) : []);
      } catch {
        if (live) setRealRows([]);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sample, range, from, to]);

  const rows = sample ? SAMPLE.filter((r) => r.at >= span[0] && r.at <= span[1]) : (realRows ?? []);
  const sum = (k: (r: Row) => string) => {
    const m = new Map<string, { tokens: number; cost: number; anyCost: boolean }>();
    for (const r of rows) { const key = k(r); const cur = m.get(key) ?? { tokens: 0, cost: 0, anyCost: false }; cur.tokens += r.tokensIn + r.tokensOut; if (r.costReported && r.costUsd !== null) { cur.cost += r.costUsd; cur.anyCost = true; } m.set(key, cur); }
    return [...m.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
  };
  const byAccount = sum((r) => `${r.provider}|${r.account}`);
  const byFeature = sum((r) => r.feature);
  const byProject = sum((r) => r.project);
  const totalTokens = rows.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);
  const totalCost = rows.reduce((n, r) => n + (r.costReported ? r.costUsd ?? 0 : 0), 0);
  const anyCost = rows.some((r) => r.costReported);

  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">USAGE . WHAT JARVIS USED AND WHAT IS LEFT</span>
          <span className="font-mono-tech text-[10px] text-[var(--alert)]">{sample ? 'MOCK SAMPLE . NOTHING IS METERED YET' : realRows === null ? 'REAL . LOADING' : realRows.length ? 'REAL . PROVIDER-REPORTED ONLY' : 'REAL . NOTHING METERED IN THIS PERIOD'}</span>
        </div>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          Only numbers a provider actually reported can appear here. No estimates, no guesses, no filling in for a provider that stayed silent.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {([['today', 'TODAY'], ['7d', 'LAST 7 DAYS'], ['30d', 'LAST 30 DAYS'], ['custom', 'CUSTOM']] as const).map(([id, label]) => (
            <button key={id} type="button" className={`${btn} ${range === id ? 'active' : ''}`} onClick={() => setRange(id)}>{label}</button>
          ))}
          {range === 'custom' && (
            <>
              <input aria-label="From date" type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
              <input aria-label="To date" type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <button type="button" className={btn} onClick={() => setSample((s) => !s)}>{sample ? 'SHOW THE REAL VIEW' : 'SHOW THE MOCK SAMPLE'}</button>
        </div>
      </div>

      {!sample && realRows !== null && realRows.length === 0 && (
        <div className="hud-panel corner-brackets p-4 flex flex-col gap-2" aria-label="Real usage empty">
          <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">NOTHING METERED IN THIS PERIOD</span>
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">No provider has reported usage in the selected dates, so JARVIS shows nothing instead of a zero that looks like measured fact.</p>
        </div>
      )}

      {(sample || (realRows ?? []).length > 0) && rows.length > 0 && (
        <>
          <div className="hud-panel corner-brackets p-3 flex flex-col gap-1.5">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">TOTAL IN THIS PERIOD {sample && <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span>}</span>
            <span className="font-mono-tech text-[11px] text-[var(--text-main)]">{fmt(totalTokens)} tokens . {anyCost ? `${money(totalCost)} reported cost` : 'cost not reported by these providers'} . {rows.length} metered entries</span>
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">PER PROVIDER AND ACCOUNT {sample && <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span>}</span>
            <div className="overflow-x-auto">
              <table className="w-full font-mono-tech text-[11px] text-[var(--text-main)]">
                <thead><tr className="text-[var(--text-dim)] text-left"><th className="pr-3">ACCOUNT</th><th className="pr-3">TOKENS</th><th className="pr-3">COST</th><th className="pr-3">QUOTA LEFT</th></tr></thead>
                <tbody>
                  {byAccount.map(([k, v]) => { const [provider, account] = k.split('|'); const quota = rows.find((r) => r.provider === provider && r.account === account)?.quota ?? null; const left = quota === null ? null : quota - v.tokens; return (
                    <tr key={k}><td className="pr-3">{provider} . {account}</td><td className="pr-3">{fmt(v.tokens)}</td><td className="pr-3">{v.anyCost ? money(v.cost) : 'not reported'}</td><td className="pr-3">{left === null ? 'unknown . provider has not reported it' : `${fmt(Math.max(0, left))} of ${fmt(quota as number)}${left <= 0 ? ' . over quota' : ''}`}</td></tr>); })}
                </tbody>
              </table>
            </div>
            <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">Quota is read from the provider once that account is connected; it is never typed by hand. Until then it stays unknown, and JARVIS shows unknown rather than a made-up number.</p>
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">WHERE IT WENT . BY FEATURE {sample && <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span>}</span>
            {byFeature.map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">
                <span className="w-[130px] text-[var(--text-dim)]">{k}</span>
                <span className="flex-1 h-2 rounded bg-black/40 overflow-hidden"><span className="block h-full" style={{ width: `${totalTokens ? Math.max(2, Math.round((v.tokens / totalTokens) * 100)) : 0}%`, background: 'var(--primary)' }} /></span>
                <span className="w-[90px] text-right">{fmt(v.tokens)}</span>
                <span className="w-[80px] text-right text-[var(--text-dim)]">{v.anyCost ? money(v.cost) : ''}</span>
              </div>
            ))}
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">WHERE IT WENT . BY PROJECT OR GENERAL {sample && <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span>}</span>
            {byProject.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
                <span>{k === 'general' ? 'GENERAL . not tied to a project' : k}</span>
                <span>{fmt(v.tokens)} tokens{v.anyCost ? ` . ${money(v.cost)}` : ''}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
