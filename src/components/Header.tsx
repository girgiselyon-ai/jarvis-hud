import { setHudTheme } from '../lib/hudActions';
import { useHud } from '../lib/store';
import type { ThemeName } from '../lib/store';

const THEMES: Array<{ id: ThemeName; label: string }> = [
  { id: 'astral', label: 'ASTRAL' },
  { id: 'mark7', label: 'MARK VII' },
  { id: 'stealth', label: 'STEALTH' },
  { id: 'combat', label: 'COMBAT' },
];

export function Header() {
  const state = useHud();

  const badgeLabel =
    state.alertLevel === 'critical'
      ? 'CRITICAL ALERT'
      : state.alertLevel === 'caution'
        ? 'CAUTION'
        : state.theme === 'combat'
          ? 'COMBAT ALERT'
          : state.theme === 'stealth'
            ? 'STEALTH CLOAK'
            : 'ONLINE';

  const badgeTone =
    state.alertLevel === 'critical'
      ? 'bg-[rgba(255,42,85,0.18)] border-[#ff2a55] text-[#ff2a55]'
      : state.alertLevel === 'caution'
        ? 'bg-[rgba(var(--accent-rgb),0.18)] border-[var(--accent)] text-[var(--accent)]'
        : 'bg-[rgba(var(--primary-rgb),0.15)] border-[rgba(var(--primary-rgb),0.4)] text-[var(--primary)]';

  return (
    <header className="relative z-10 hud-panel corner-brackets px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg border border-[var(--primary)] flex items-center justify-center bg-[rgba(var(--primary-rgb),0.12)] shadow-[0_0_12px_rgba(var(--primary-rgb),0.4)]">
          <svg
            className="w-6 h-6 text-[var(--primary)] animate-spin"
            style={{ animationDuration: '18s' }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="12" cy="12" r="9" strokeDasharray="4 2" />
            <circle cx="12" cy="12" r="4" />
            <path d="M12 1v3M12 20v3M1 12h3M20 12h3" />
          </svg>
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-orbitron font-bold text-base sm:text-lg tracking-widest text-[var(--primary)] glow-text">
              J.A.R.V.I.S. // OS v7.4
            </h1>
            <span
              id="sysAlertBadge"
              className={`font-mono-tech text-[10px] sm:text-xs px-2 py-0.5 rounded border tracking-wider ${badgeTone}`}
            >
              {badgeLabel}
            </span>
          </div>
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)] tracking-wider">
            STARK INDUSTRIES NEURAL TELEMETRY INTERFACE // NODE:{' '}
            <span id="nodeLocation">{state.nodeLocation}</span>
          </p>
        </div>
      </div>

      <div className="hidden xl:flex items-center gap-6 font-mono-tech text-xs text-[var(--text-dim)]">
        <div>
          UPTIME: <span id="sysUptime" className="text-[var(--primary)]">{state.uptime}</span>
        </div>
        <div>
          ENCRYPTION: <span className="text-[var(--primary)]">AES-4096-Q</span>
        </div>
        <div>
          CORE TEMP: <span id="coreTemp" className="text-[var(--accent)]">{state.coreTemp}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 ml-auto sm:ml-0">
        <div
          className="flex items-center gap-1.5 bg-black/40 p-1 rounded-lg border border-[rgba(var(--primary-rgb),0.25)]"
          role="group"
          aria-label="HUD Color Protocol"
        >
          {THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => setHudTheme(theme.id)}
              id={`theme-${theme.id}`}
              aria-pressed={state.theme === theme.id}
              className={`hud-btn px-2 py-1 text-[10px] font-orbitron tracking-wide whitespace-nowrap ${
                state.theme === theme.id ? 'active' : ''
              }`}
            >
              {theme.label}
            </button>
          ))}
        </div>

        <div className="text-right font-mono-tech pl-2 border-l border-[rgba(var(--primary-rgb),0.25)]">
          <div id="hudClock" className="text-sm sm:text-base font-bold text-[var(--primary)] glow-text leading-tight">
            {state.clock}
          </div>
          <div id="hudDate" className="text-[10px] text-[var(--text-dim)] tracking-widest uppercase">
            {state.dateLabel}
          </div>
        </div>
      </div>
    </header>
  );
}
