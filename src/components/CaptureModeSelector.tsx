import {
  getCaptureMode,
  setCaptureMode,
  useProjects,
  type CaptureMode,
} from '../lib/projects';

const MODES: Array<{ id: CaptureMode; label: string; hint: string }> = [
  { id: 'approval_required', label: 'ASK ME', hint: 'JARVIS proposes, you approve' },
  { id: 'automatic', label: 'AUTO', hint: 'JARVIS saves directly, undoable' },
  { id: 'manual_only', label: 'MANUAL', hint: 'only you write memory' },
];

/** The one place to choose how JARVIS writes memory. Shown first in Library > Memory. */
export function CaptureModeSelector() {
  useProjects();
  const mode = getCaptureMode();
  return (
    <div className="hud-panel p-3.5 sm:p-4">
      <div className="flex flex-col gap-1 font-mono-tech text-[10px] tracking-widest">
          <span className="text-[var(--text-dim)]">CAPTURE MODE</span>
          <div className="flex gap-1.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => setCaptureMode(m.id)}
                className={`flex-1 rounded-lg border py-1 ${mode === m.id ? 'border-[rgba(var(--primary-rgb),0.7)] text-[var(--primary)] bg-[rgba(var(--primary-rgb),0.1)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="text-[var(--text-dim)] normal-case tracking-normal">{MODES.find((m) => m.id === mode)?.hint}</span>
        </div>

    </div>
  );
}
