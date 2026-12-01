import { useProviders, PROV_LABEL } from '../lib/useProviders';


const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

export function ProvidersCard() {
  const { provs, draft, err, killed, dirty, save, toggle, discard, enabledCount } = useProviders();

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">03 // PROVIDERS</span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">
          {err || (killed ? 'KILL SWITCH ACTIVE' : `${enabledCount}/${provs.length} ENABLED`)}
        </span>
      </div>
      <div className="flex flex-col gap-1 font-mono-tech text-xs">
        {provs.map((p) => {
          const on = p.id in draft ? draft[p.id] : p.policy.enabled;
          const h = p.health;
          return (
            <div key={p.id} className="flex items-center justify-between bg-black/30 px-2.5 py-1 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
              <div className="flex flex-col min-w-0">
                <span className={`font-semibold tracking-wider ${on ? 'text-[var(--text-main)]' : 'text-[var(--text-dim)]'}`}>{p.name}</span>
                <span className="text-[10px] text-[var(--text-dim)] truncate">
                  {PROV_LABEL[p.state] ?? p.state} // {p.policy.mode === 'mock' ? 'MOCK' : 'LIVE'} // ok {ago(h?.lastOk)} // {h?.ok24h ?? 0}/{h?.fail24h ?? 0}
                </span>
              </div>
              <button
                type="button"
                aria-label={`Toggle ${p.name}`}
                aria-pressed={on}
                className={`sys-switch ${on ? 'on' : ''}`}
                onClick={() => toggle(p)}
              />
            </div>
          );
        })}
        {!provs.length && !err && <span className="text-[var(--text-dim)]">loading...</span>}
      </div>
      <div className="flex items-center gap-2 font-mono-tech text-[10px] tracking-widest">
        {dirty && <span className="text-[var(--accent)]">unsaved changes</span>}
        <span className="ml-auto" />
        <button type="button" disabled={!dirty} onClick={discard} className="hud-btn px-2.5 py-1 disabled:opacity-40">DISCARD</button>
        <button type="button" disabled={!dirty} onClick={() => void save()} className="hud-btn px-2.5 py-1 disabled:opacity-40">SAVE</button>
      </div>
    </div>
  );
}
