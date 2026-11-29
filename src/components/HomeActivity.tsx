import { useActivity } from '../lib/activity';

export function HomeActivity() {
  const act = useActivity();
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">02 // ACTIVITY</span>
        <span className="font-mono-tech text-[10px] text-[var(--accent)]">{act.thinking ? 'RUNNING' : 'IDLE'}</span>
      </div>
      {act.steps.length === 0 ? (
        <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">No request yet. Each real step of a request shows here.</div>
      ) : (
        act.steps.slice(-6).map((s) => (
          <div key={s.id} className={`font-mono-tech text-[11px] border-l-2 pl-2 ${s.status === 'warn' ? 'border-[var(--alert)] text-[var(--alert)]' : 'border-[var(--primary)] text-[var(--text-main)]'}`}>
            <span className="text-[var(--text-dim)]">{s.at}</span> {s.label}
          </div>
        ))
      )}
    </div>
  );
}
