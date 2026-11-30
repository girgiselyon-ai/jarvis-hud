import { useState } from 'react';

/**
 * Usage screen (design mock, v1.3): what JARVIS used, per provider and per account, what is left, and where it went.
 * Only metered numbers may appear here. Nothing is metered yet, so the default view says exactly that, and the sample
 * view is labelled MOCK everywhere it appears. Real numbers will come from api/_lib/usage.ts, which only records
 * amounts a provider actually reported.
 */
const btn = 'hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const DAY = 24 * 60 * 60 * 1000;
interface Row { account: string; provider: string; tokensIn: number; tokensOut: number; cost: number; quota: number | null; feature: string; project: string; at: number }
const NOW = Date.UTC(2026, 10, 30, 12);
const SAMPLE: Row[] = [
  { account: 'girgiselyon@gmail.com', provider: 'GOOGLE', tokensIn: 182_400, tokensOut: 41_200, cost: 0, quota: 1_000_000, feature: 'CHAT', project: 'general', at: NOW - 2 * 3600_000 },
  { account: 'girgiselyon@gmail.com', provider: 'GOOGLE', tokensIn: 12_000, tokensOut: 3_000, cost: 0, quota: 1_000_000, feature: 'FILES & DRIVE', project: 'jarvis-hud', at: NOW - 26 * 3600_000 },
  { account: 'ChatGPT Plus', provider: 'OPENAI', tokensIn: 240_000, tokensOut: 96_000, cost: 0.42, quota: 500_000, feature: 'CHAT', project: 'jarvis-hud', at: NOW - 5 * 3600_000 },
  { account: 'ChatGPT Plus', provider: 'OPENAI', tokensIn: 0, tokensOut: 0, cost: 0.0336, quota: 500_000, feature: 'IMAGES', project: 'jarvis-hud', at: NOW - 9 * 3600_000 },
  { account: 'Claude Pro', provider: 'ANTHROPIC', tokensIn: 96_000, tokensOut: 38_000, cost: 0.18, quota: null, feature: 'CODE', project: 'jarvis-hud', at: NOW - 3 * DAY },
  { account: 'Claude Pro', provider: 'ANTHROPIC', tokensIn: 40_000, tokensOut: 9_000, cost: 0.05, quota: null, feature: 'CHAT', project: 'general', at: NOW - 9 * DAY },
];
const fmt = (n: number) => n.toLocaleString('en-US');
const money = (n: number) => `$${n.toFixed(4)}`;

export function UsagePanel() {
  const [sample, setSample] = useState(true);
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'custom'>('7d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const span = range === 'today' ? [NOW - DAY, NOW] : range === '7d' ? [NOW - 7 * DAY, NOW] : range === '30d' ? [NOW - 30 * DAY, NOW] : [Date.parse(from || '2026-11-01'), Date.parse(to || '2026-11-30') + DAY];
  const rows = sample ? SAMPLE.filter((r) => r.at >= span[0] && r.at <= span[1]) : [];
  const sum = (k: (r: Row) => string) => {
    const m = new Map<string, { tokens: number; cost: number }>();
    for (const r of rows) { const key = k(r); const cur = m.get(key) ?? { tokens: 0, cost: 0 }; cur.tokens += r.tokensIn + r.tokensOut; cur.cost += r.cost; m.set(key, cur); }
    return [...m.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
  };
  const byAccount = sum((r) => `${r.provider}|${r.account}`);
  const byFeature = sum((r) => r.feature);
  const byProject = sum((r) => r.project);
  const totalTokens = rows.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);
  const totalCost = rows.reduce((n, r) => n + r.cost, 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">USAGE . WHAT JARVIS USED AND WHAT IS LEFT</span>
          <span className="font-mono-tech text-[10px] text-[var(--alert)]">{sample ? 'MOCK SAMPLE . NOTHING IS METERED YET' : 'REAL . NOTHING METERED YET'}</span>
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
          <button type="button" className={btn} onClick={() => setSample((s) => !s)}>{sample ? 'SHOW THE REAL (EMPTY) VIEW' : 'SHOW THE MOCK SAMPLE'}</button>
        </div>
      </div>

      {!sample && (
        <div className="hud-panel corner-brackets p-4 flex flex-col gap-2" aria-label="Real usage empty">
          <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">NOTHING METERED IN THIS PERIOD</span>
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">No provider has reported usage in the selected dates, so JARVIS shows nothing instead of a zero that looks like measured fact.</p>
        </div>
      )}

      {sample && (
        <>
          <div className="hud-panel corner-brackets p-3 flex flex-col gap-1.5">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">TOTAL IN THIS PERIOD <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span></span>
            <span className="font-mono-tech text-[11px] text-[var(--text-main)]">{fmt(totalTokens)} tokens . {money(totalCost)} reported cost . {rows.length} metered entries</span>
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">PER PROVIDER AND ACCOUNT <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span></span>
            <div className="overflow-x-auto">
              <table className="w-full font-mono-tech text-[11px] text-[var(--text-main)]">
                <thead><tr className="text-[var(--text-dim)] text-left"><th className="pr-3">ACCOUNT</th><th className="pr-3">TOKENS</th><th className="pr-3">COST</th><th className="pr-3">QUOTA LEFT</th></tr></thead>
                <tbody>
                  {byAccount.map(([k, v]) => { const [provider, account] = k.split('|'); const quota = rows.find((r) => r.provider === provider && r.account === account)?.quota ?? null; const left = quota === null ? null : quota - v.tokens; return (
                    <tr key={k}><td className="pr-3">{provider} . {account}</td><td className="pr-3">{fmt(v.tokens)}</td><td className="pr-3">{money(v.cost)}</td><td className="pr-3">{left === null ? 'unknown . provider has not reported it' : `${fmt(Math.max(0, left))} of ${fmt(quota as number)}${left <= 0 ? ' . over quota' : ''}`}</td></tr>); })}
                </tbody>
              </table>
            </div>
            <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">Quota is read from the provider once that account is connected; it is never typed by hand. Until then it stays unknown, and JARVIS shows unknown rather than a made-up number.</p>
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">WHERE IT WENT . BY FEATURE <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span></span>
            {byFeature.map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">
                <span className="w-[130px] text-[var(--text-dim)]">{k}</span>
                <span className="flex-1 h-2 rounded bg-black/40 overflow-hidden"><span className="block h-full" style={{ width: `${totalTokens ? Math.max(2, Math.round((v.tokens / totalTokens) * 100)) : 0}%`, background: 'var(--primary)' }} /></span>
                <span className="w-[90px] text-right">{fmt(v.tokens)}</span>
                <span className="w-[80px] text-right text-[var(--text-dim)]">{money(v.cost)}</span>
              </div>
            ))}
          </div>

          <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">WHERE IT WENT . BY PROJECT OR GENERAL <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK SAMPLE</span></span>
            {byProject.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
                <span>{k === 'general' ? 'GENERAL . not tied to a project' : k}</span>
                <span>{fmt(v.tokens)} tokens . {money(v.cost)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
