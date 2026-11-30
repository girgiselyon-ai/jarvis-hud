import { useState } from 'react';
import { executeCommand, startVoiceLoop, stopVoiceLoop } from '../lib/jarvis';
import { getHudState, logTerminal, useHud } from '../lib/store';
import { setView, useView, type View } from '../lib/view';
import { toggleCosmosExpand } from '../lib/fullscreen';

// STATUS reads live subsystems and render load, SCAN sweeps the real radar
// contacts, CLEAR purges the buffer. HOUSE PARTY, ALERT and HELP only changed
// cosmetics or printed a static list, so they gave the banner space to
// buttons that do work: CLEAR and SAVE LOG (a real copy of the terminal).
const QUICK_COMMANDS = ['status', 'scan', 'clear'];

const VIEWS: Array<{ id: View; label: string; hint: string }> = [
  { id: 'full', label: 'FULL SCREEN', hint: 'cosmos fills the whole page (default)' },
  { id: 'centered', label: 'CENTERED', hint: 'cosmos big in the middle, panels around it' },
];

function saveLog(): void {
  const rows = getHudState().terminal.map((e) => `[${e.ts}] ${e.level.toUpperCase()} ${e.text}`);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const blob = new Blob([`JARVIS TERMINAL LOG ${new Date().toISOString()}\n\n${rows.join('\n')}\n`], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `jarvis-log-${stamp}.txt`;
  a.click();
  URL.revokeObjectURL(a.href);
  logTerminal(`TERMINAL LOG SAVED (${rows.length} lines) AS jarvis-log-${stamp}.txt.`, 'info');
}

export function CommandConsole() {
  const [value, setValue] = useState('');
  const view = useView();
  const voice = useHud().voiceLoop;

  return (
    <footer className="relative z-10 hud-panel corner-brackets px-3.5 py-2.5 flex flex-wrap items-center gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono-tech text-[11px] text-[var(--text-dim)] mr-1">QUICK EXEC:</span>
        {QUICK_COMMANDS.map((command) => (
          <button
            key={command}
            type="button"
            onClick={() => executeCommand(command)}
            className="hud-btn px-2.5 py-1 font-mono-tech text-xs"
          >
            {command.toUpperCase()}
          </button>
        ))}
        <button type="button" onClick={saveLog} className="hud-btn px-2.5 py-1 font-mono-tech text-xs" title="Download the terminal log as a text file (handy for sharing a fault).">
          SAVE LOG
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          id="bannerVoice"
          aria-pressed={voice}
          onClick={() => (voice ? stopVoiceLoop() : void startVoiceLoop())}
          title="Continuous voice chat from any tab: speak, JARVIS answers aloud, then listens again. The mic stays closed while JARVIS speaks. Risky actions still need a click on CONFIRM, never a spoken yes."
          className={`hud-btn px-2.5 py-1 font-mono-tech text-xs ${voice ? 'active' : ''}`}
        >
          {voice ? 'VOICE: STOP' : 'VOICE CHAT'}
        </button>
        <span className="inline-flex items-center gap-1 font-mono-tech text-[10px]" role="group" aria-label="View">
          <span className="text-[var(--text-dim)] tracking-widest">VIEW</span>
          {VIEWS.map((o) => (
            <button key={o.id} type="button" title={o.hint} aria-pressed={view === o.id} onClick={() => setView(o.id)} className={`hud-btn px-2 py-1 text-[10px] tracking-widest ${view === o.id ? 'active' : ''}`}>
              {o.label}
            </button>
          ))}
          <button type="button" onClick={toggleCosmosExpand} className="hud-btn px-2 py-1 text-[10px] tracking-widest" title="Browser fullscreen for the cosmos (works in both views).">
            EXPAND
          </button>
        </span>
      </div>

      <form
        id="commandForm"
        onSubmit={(event) => {
          event.preventDefault();
          const raw = value.trim();
          if (!raw) return;
          setValue('');
          executeCommand(raw);
        }}
        className="flex items-center gap-2 flex-1 basis-[280px] min-w-0 max-w-xl ml-auto"
      >
        <div className="flex items-center flex-1 bg-black/50 border border-[rgba(var(--primary-rgb),0.35))] focus-within:border-[var(--primary)] focus-within:shadow-[0_0_12px_rgba(var(--primary-rgb),0.35)] rounded-lg px-3 py-1.5 transition-all">
          <span className="font-mono-tech text-xs text-[var(--primary)] mr-2">JARVIS&gt;</span>
          <input
            id="quickInput"
            type="text"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Enter directive (e.g., status, scan, clear)..."
            className="w-full bg-transparent border-none outline-none font-mono-tech text-xs text-[var(--text-main)] placeholder-[var(--text-dim)]"
          />
        </div>
        <button type="submit" className="hud-btn px-4 py-1.5 font-orbitron text-xs font-bold tracking-wider">
          EXEC
        </button>
      </form>
    </footer>
  );
}
