import { toggleSubsystemIndex } from '../lib/hudActions';
import { useHud } from '../lib/store';

export function SubsystemMatrix() {
  const { subsystems } = useHud();
  const activeCount = subsystems.filter((sys) => sys.active).length;

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          02 // SUBSYSTEM MATRIX
        </span>
        <span id="activeSubCount" className="font-mono-tech text-[10px] text-[var(--primary)]">
          {activeCount}/{subsystems.length} ONLINE
        </span>
      </div>

      <div id="subsystemList" className="flex flex-col gap-2 font-mono-tech text-xs">
        {subsystems.map((sys, index) => (
          <div
            key={sys.id}
            className="flex items-center justify-between bg-black/30 px-2.5 py-2 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] hover:border-[rgba(var(--primary-rgb),0.35)] transition-colors"
          >
            <div className="flex flex-col">
              <span
                className={`font-semibold tracking-wider ${
                  sys.active ? 'text-[var(--text-main)]' : 'text-[var(--text-dim)]'
                }`}
              >
                {sys.name}
              </span>
              <span className="text-[10px] text-[var(--text-dim)]">
                {sys.code} // {sys.active ? 'NOMINAL' : 'STANDBY'}
              </span>
            </div>
            <button
              type="button"
              aria-label={`Toggle ${sys.name}`}
              aria-pressed={sys.active}
              className={`sys-switch ${sys.active ? 'on' : ''}`}
              onClick={() => toggleSubsystemIndex(index)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
