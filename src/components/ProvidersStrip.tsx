import { useProviders, PROV_LABEL } from '../lib/useProviders';

const STATE_COLOR: Record<string, string> = {
  ready: '#34d399',
  mock_ready: '#f5c542',
  credential_failed: 'var(--alert)',
  no_credential: 'var(--text-dim)',
  disabled: 'var(--text-dim)',
  mock_disabled: 'var(--text-dim)',
};

/** Compact horizontal providers row for the full cosmos view, above the story bar.
 *  Same staged-toggle semantics as the home card: a flip is a draft until SAVE. */
export function ProvidersStrip({ status }: { status: string }) {
  const { provs, draft, err, killed, dirty, save, toggle, discard } = useProviders();
  return (
    <div className="glass-card px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto font-mono-tech text-[10px] pointer-events-auto" aria-label="providers">
      {provs.map((p) => {
        const on = p.id in draft ? draft[p.id] : p.policy.enabled;
        return (
          <span key={p.id} className="flex items-center gap-1.5 shrink-0 border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-0.5 bg-black/30" title={`${PROV_LABEL[p.state] ?? p.state} // ${p.policy.mode === 'mock' ? 'MOCK' : 'LIVE'} // ok ${p.health?.ok24h ?? 0}/${p.health?.fail24h ?? 0} in 24h`}>
            <span className={`font-semibold tracking-wider ${on ? 'text-[var(--text-main)]' : 'text-[var(--text-dim)]'}`}>{p.name}</span>
            <span style={{ color: STATE_COLOR[p.state] ?? 'var(--text-dim)' }}>{(PROV_LABEL[p.state] ?? p.state).replace(' READY', '')}</span>
            <button type="button" aria-label={`Toggle ${p.name}`} aria-pressed={on} className={`sys-switch small ${on ? 'on' : ''}`} onClick={() => toggle(p)} />
          </span>
        );
      })}
      {!provs.length && <span className="text-[var(--text-dim)]">{err || 'loading providers...'}</span>}
      {dirty && (
        <span className="flex items-center gap-1 shrink-0">
          <span className="text-[var(--accent)]">unsaved</span>
          <button type="button" className="hud-btn px-1.5 py-0.5 text-[9px]" onClick={discard}>DISCARD</button>
          <button type="button" className="hud-btn px-1.5 py-0.5 text-[9px]" onClick={() => void save()}>SAVE</button>
        </span>
      )}
      {killed && <span className="text-[var(--alert)] shrink-0">KILL SWITCH ACTIVE</span>}
      <span className="ml-auto text-[var(--text-dim)] tracking-widest hidden lg:inline shrink-0">NEURAL COSMOS . {status} . click a node to zoom</span>
    </div>
  );
}
