import { useState } from 'react';
import { executeCommand } from '../lib/jarvis';

const QUICK_COMMANDS = ['status', 'scan', 'protocol house party', 'alert', 'help'];

export function CommandConsole() {
  const [value, setValue] = useState('');

  return (
    <footer className="relative z-10 hud-panel corner-brackets px-3.5 py-2.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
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
        className="flex items-center gap-2 flex-1 max-w-xl"
      >
        <div className="flex items-center flex-1 bg-black/50 border border-[rgba(var(--primary-rgb),0.35)] focus-within:border-[var(--primary)] focus-within:shadow-[0_0_12px_rgba(var(--primary-rgb),0.35)] rounded-lg px-3 py-1.5 transition-all">
          <span className="font-mono-tech text-xs text-[var(--primary)] mr-2">JARVIS&gt;</span>
          <input
            id="commandInput"
            type="text"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Enter directive (e.g., status, scan, protocol house party, alert, clear)..."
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
