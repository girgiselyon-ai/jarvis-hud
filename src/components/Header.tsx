import { COPY } from '../lib/copy';
import { useState } from 'react';
import { logoutSession } from '../lib/projects';
import { BrainSelector } from './BrainSelector';
import { NotificationCenter } from './NotificationCenter';
import { KillSwitch } from './KillSwitch';
import { useWake } from '../lib/wake';
import { useHud } from '../lib/store';
import { setHudTheme } from '../lib/hudActions';

export function Header() {
  const [loggingOut,setLoggingOut]=useState(false);
  const [logoutError,setLogoutError]=useState('');
  const logout=async()=>{setLoggingOut(true);setLogoutError('');try{await logoutSession();}catch(e){setLogoutError(e instanceof Error?e.message:'Logout failed');setLoggingOut(false);}};
  const wake = useWake();
  const state = useHud();

  const badgeLabel =
    state.linkKilled
      ? 'LINK CUT'
      : state.alertLevel === 'critical'
        ? 'CRITICAL ALERT'
        : state.alertLevel === 'caution'
          ? 'CAUTION'
          : state.theme === 'combat'
            ? 'COMBAT ALERT'
            : 'ONLINE';

  const badgeTone =
    state.linkKilled || state.alertLevel === 'critical'
      ? 'bg-[rgba(var(--danger-rgb),0.18)] border-[var(--danger)] text-[var(--danger)]'
      : state.alertLevel === 'caution'
        ? 'bg-[rgba(var(--accent-rgb),0.18)] border-[var(--accent)] text-[var(--accent)]'
        : 'bg-[rgba(var(--primary-rgb),0.15)] border-[rgba(var(--primary-rgb),0.4)] text-[var(--primary)]';

  return (
    <header className="relative z-10 hud-panel corner-brackets px-2.5 py-1.5 sm:px-3 sm:py-2 flex flex-nowrap items-center justify-between gap-2 sm:gap-3 overflow-x-auto">
      {logoutError&&<p role="alert" className="w-full font-mono-tech text-xs text-[var(--alert)]">{logoutError}</p>}
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <button type="button" aria-label="Go to Home" title="Home" onClick={() => { window.location.hash = 'home'; window.scrollTo({ top: 0 }); }} className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg border border-[var(--primary)] flex items-center justify-center bg-[rgba(var(--primary-rgb),0.12)] shadow-[0_0_12px_rgba(var(--primary-rgb),0.4)]">
          <svg
            className="w-4 h-4 sm:w-6 sm:h-6 text-[var(--primary)] animate-spin"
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
        </button>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 onClick={() => { window.location.hash = 'home'; }} className="cursor-pointer font-orbitron font-bold text-[12px] sm:text-lg tracking-widest text-[var(--primary)] glow-text">
              Jarvis OS V 3.6.9
            </h1>
            <span id="sysAlertBadge" className={`font-mono-tech text-[9px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded border tracking-wider ${badgeTone}`}>{badgeLabel}</span>
            <button type="button" aria-label={loggingOut?'Logging out':'Log out'} title={loggingOut?'Logging out':'Log out'} disabled={loggingOut} onClick={()=>void logout()}
              className="shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-red-500 bg-red-950/70 text-red-400 hover:bg-red-800 hover:text-white flex items-center justify-center disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M12 2v10M6 5a9 9 0 1 0 12 0"/></svg>
            </button>
            <KillSwitch />
            {wake.status === 'listening' && <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded border border-[var(--primary)] text-[var(--primary)] tracking-wider">WAKE: LISTENING</span>}
          </div>
          <p className="font-mono-tech text-[9px] sm:text-[10px] text-[var(--text-dim)] tracking-wider leading-tight whitespace-nowrap">
            {COPY.tagline}
          </p>
        </div>
      </div>

      <div className="hidden xl:flex shrink-0 flex-nowrap items-center gap-4 font-mono-tech text-[11px] text-[var(--text-dim)]">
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

      <div className="flex shrink-0 flex-nowrap items-center gap-2 ml-auto">
        <NotificationCenter />
        <BrainSelector />

        <div className="flex items-center gap-1.5 self-center" role="group" aria-label="HUD colour">
          {([['base', '#9d6bff', 'Mauve (default)'], ['mark7', '#00f0ff', 'Cyan'], ['solar', '#f5c542', 'Gold']] as const).map(([t, c, label]) => (
            <button key={t} type="button" title={label} aria-label={`HUD colour ${label}`} aria-pressed={state.theme === t} onClick={() => setHudTheme(t)}
              className={`w-3 h-3 rounded-full border transition-transform hover:scale-125 ${state.theme === t ? 'ring-1 ring-offset-1 ring-offset-transparent ring-white/70 scale-110' : 'opacity-60'}`}
              style={{ background: c, borderColor: 'rgba(255,255,255,0.35)' }} />
          ))}
        </div>

        <div className="text-right font-mono-tech pl-1.5 sm:pl-2 border-l border-[rgba(var(--primary-rgb),0.25)]">
          <div id="hudClock" className="text-xs sm:text-base font-bold text-[var(--primary)] glow-text leading-tight">
            {state.clock}
          </div>
          <div id="hudDate" className="text-[9px] sm:text-[10px] text-[var(--text-dim)] tracking-widest uppercase">
            {state.dateLabel}
          </div>
        </div>
      </div>
    </header>
  );
}
