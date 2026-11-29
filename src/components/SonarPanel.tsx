import { useEffect, useRef } from 'react';
import { addRenderer } from '../lib/frameLoop';
import { renderRadar } from '../lib/renderers';
import { useHud } from '../lib/store';

const LEVEL_CLASS: Record<string, string> = {
  info: 'text-[var(--primary)]',
  warn: 'text-[var(--accent)]',
  alert: 'text-[#ff2a55] font-bold',
  jarvis: 'text-white font-semibold',
};

export function SonarPanel({ showTerminal = true }: { showTerminal?: boolean }) {
  const state = useHud();
  const radarRef = useRef<HTMLCanvasElement>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const radarActive = state.subsystems.find((sys) => sys.id === 'radar')?.active ?? false;

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    return addRenderer((now) => {
      renderRadar(canvas, now, radarActive);
    });
  }, [radarActive]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (terminal) terminal.scrollTop = terminal.scrollHeight;
  }, [state.terminal]);

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3 flex-1">
      <div className="panel-header pb-1.5 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          00 // SONAR &amp; LOGS
        </span>
        <span id="radarContactCount" className="font-mono-tech text-[10px] text-[var(--accent)]">
          {state.subsystems.find((s) => s.id === 'radar')?.active ? 3 : 0} CONTACTS
        </span>
      </div>

      <div className="flex items-center gap-3 bg-black/35 p-2 rounded-lg border border-[rgba(var(--primary-rgb),0.18)]">
        <div className="w-24 h-24 flex-shrink-0 relative">
          <canvas id="radarCanvas" ref={radarRef} className="w-full h-full block rounded-full" />
        </div>
        <div className="font-mono-tech text-[11px] space-y-1 overflow-hidden">
          <div className="text-[var(--primary)] font-bold truncate">PERIMETER SWEEP</div>
          <div className="text-[var(--text-dim)]">
            LAT: <span className="text-[var(--text-main)]">27.9158° N</span>
          </div>
          <div className="text-[var(--text-dim)]">
            LON: <span className="text-[var(--text-main)]">34.3299° E</span>
          </div>
          <div className="text-[var(--text-dim)]">
            ALT: <span className="text-[var(--accent)]">14,200 FT</span>
          </div>
        </div>
      </div>

      {showTerminal && (
      <div
        id="terminalLog"
        ref={terminalRef}
        aria-live="polite"
        className="terminal-scroll flex-1 min-h-[115px] max-h-[165px] overflow-y-auto bg-black/45 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[11px] space-y-1 leading-relaxed"
      >
        {state.terminal.map((entry) => (
          <div key={entry.id}>
            <span className="text-[var(--text-dim)]">[{entry.ts}]</span>{' '}
            <span className={LEVEL_CLASS[entry.level] ?? LEVEL_CLASS.info}>{entry.text}</span>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
