import { useState } from 'react';
import { logoutSession } from '../lib/projects';
import { BrainSelector } from './BrainSelector';
import { NotificationCenter } from './NotificationCenter';
import { useWake } from '../lib/wake';
import { useHud } from '../lib/store';

export function Header() {
  const [loggingOut,setLoggingOut]=useState(false);
  const [logoutError,setLogoutError]=useState('');
  const logout=async()=>{setLoggingOut(true);setLogoutError('');try{await logoutSession();}catch(e){setLogoutError(e instanceof Error?e.message:'Logout failed');setLoggingOut(false);}};
  const wake = useWake();
  const state = useHud();

  const badgeLabel =
    state.alertLevel === 'critical'
      ? 'CRITICAL ALERT'
      : state.alertLevel === 'caution'
        ? 'CAUTION'
        : state.theme === 'combat'
          ? 'COMBAT ALERT'
          : 'ONLINE';

  const badgeTone =
    state.alertLevel === 'critical'
      ? 'bg-[rgba(255,42,85,0.18)] border-[#ff2a55] text-[#ff2a55]'
      : state.alertLevel === 'caution'
        ? 'bg-[rgba(var(--accent-rgb),0.18)] border-[var(--accent)] text-[var(--accent)]'
        : 'bg-[rgba(var(--primary-rgb),0.15)] border-[rgba(var(--primary-rgb),0.4)] text-[var(--primary)]';

  return (
    <header className="relative z-10 hud-panel corner-brackets px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div className="w-full flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)] tracking-widest">JARVIS SESSION</span>
        <div className="flex items-center gap-2 ml-auto">
            <span
              id="sysAlertBadge"
              className={`font-mono-tech text-[10px] sm:text-xs px-2 py-0.5 rounded border tracking-wider ${badgeTone}`}
            >
              {badgeLabel}
            </span>
          <button type="button" className="hud-btn px-3 py-2 min-h-[38px] font-orbitron text-[10px] tracking-widest flex items-center gap-2" onClick={()=>void logout()} disabled={loggingOut} title="End this session and return to sign in">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 2v10M6 5a9 9 0 1 0 12 0"/></svg>{loggingOut?'LOGGING OUT...':'LOG OUT'}
          </button>
        </div>
      </div>
      {logoutError&&<p role="alert" className="w-full font-mono-tech text-xs text-[var(--alert)]">{logoutError}</p>}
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
              Jarvis OS V 3.6.9
            </h1>
            {wake.status === 'listening' && <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded border border-[var(--primary)] text-[var(--primary)] tracking-wider">WAKE: LISTENING</span>}
          </div>
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)] tracking-wider">
            Elyon 936 &amp; Instinct to serve humanity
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
        <NotificationCenter />
        <BrainSelector />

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
