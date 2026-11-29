import { useEffect } from 'react';
import { setHudTheme } from '../lib/hudActions';
import { getOpMode, setOpMode, useProjects, type OpMode } from '../lib/projects';
import type { ThemeName } from '../lib/store';

// Brain mode drives the colour theme. COMBAT stays reserved for alerts.
const BRAINS: Array<{ id: OpMode; label: string; theme: ThemeName; hint: string }> = [
  { id: 'standard', label: 'STANDARD', theme: 'astral', hint: 'fast, light reasoning (violet)' },
  { id: 'deep_thinking', label: 'DEEP', theme: 'mark7', hint: 'strongest model, high reasoning (Mark VII)' },
  { id: 'automatic', label: 'AUTO', theme: 'stealth', hint: 'JARVIS picks per request (stealth)' },
];

export function BrainSelector() {
  useProjects();
  const mode = getOpMode();
  useEffect(() => {
    const b = BRAINS.find((x) => x.id === mode);
    if (b) setHudTheme(b.theme, true);
  }, [mode]);
  return (
    <div className="flex items-center gap-1.5 bg-black/40 p-1 rounded-lg border border-[rgba(var(--primary-rgb),0.25)]" role="group" aria-label="Brain mode">
      <span className="font-mono-tech text-[10px] text-[var(--text-dim)] pl-1.5">BRAIN</span>
      {BRAINS.map((b) => (
        <button key={b.id} type="button" title={b.hint} aria-pressed={mode === b.id} onClick={() => setOpMode(b.id)} className={`hud-btn px-2 py-1 text-[10px] font-orbitron tracking-wide whitespace-nowrap ${mode === b.id ? 'active' : ''}`}>
          {b.label}
        </button>
      ))}
    </div>
  );
}
