import { useEffect } from 'react';
import { applyBrainAccent } from '../lib/hudActions';
import { getOpMode, setOpMode, useProjects, type OpMode } from '../lib/projects';

// One structure for all brains: the base mauve stays; each brain only tints the accent.
// STANDARD = cyan, DEEP = gold, AUTO = light mauve at rest and follows the resolved route live.
const BRAINS: Array<{ id: OpMode; label: string; hint: string }> = [
  { id: 'standard', label: 'STANDARD', hint: 'fast, light reasoning (cyan accent)' },
  { id: 'deep_thinking', label: 'DEEP', hint: 'strongest model, high reasoning (gold accent)' },
  { id: 'automatic', label: 'AUTO', hint: 'JARVIS picks per request: task type routes to a strong enabled provider (accent follows the picked brain)' },
];

export function BrainSelector() {
  useProjects();
  const mode = getOpMode();
  useEffect(() => {
    applyBrainAccent(mode);
  }, [mode]);
  return (
    <div className="flex items-center gap-1.5 bg-black/40 p-1 rounded-lg border border-[rgba(var(--primary-rgb),0.25)]" role="group" aria-label="Brain mode">
      <span className="hidden lg:inline font-mono-tech text-[10px] text-[var(--text-dim)] pl-1.5">BRAIN</span>
      {BRAINS.map((b) => (
        <button key={b.id} type="button" title={b.hint} aria-pressed={mode === b.id} onClick={() => setOpMode(b.id)} className={`hud-btn px-2 py-1 text-[10px] font-orbitron tracking-wide whitespace-nowrap ${mode === b.id ? 'active' : ''}`}>
          {b.label}
        </button>
      ))}
    </div>
  );
}
