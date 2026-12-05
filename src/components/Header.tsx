import { COPY } from '../lib/copy';
import { useEffect, useState } from 'react';
import { logoutSession, authHeaders } from '../lib/projects';
import { BrainSelector } from './BrainSelector';
import { NotificationCenter } from './NotificationCenter';
import { KillSwitch } from './KillSwitch';
import { useWake } from '../lib/wake';
import { useHud } from '../lib/store';
import { setHudTheme } from '../lib/hudActions';

/** Real header stats, polled from the gateway: 24h request count + failures,
 *  last smoke-test verdict, and live/total providers. Shows a dash when the
 *  gateway has no answer yet instead of a made-up number. */
function useRealStats() {
  const [stats, setStats] = useState<{ req24: number; fail24: number; health: string; live: number; total: number } | null>(null);
  useEffect(() => {
    const load = async () => {
      try {
        const [nRes, sRes] = await Promise.all([
          fetch('/api/network?light=1', { headers: authHeaders() }),
          fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'limits_get' }) }),
        ]);
        const n = await nRes.json();
        const s = await sRes.json().catch(() => null);
        const provs: Array<{ policy?: { enabled?: boolean }; state?: string; health?: { ok24h?: number; fail24h?: number } }> = n.providers ?? [];
        setStats({
          req24: provs.reduce((a, p) => a + (p.health?.ok24h ?? 0) + (p.health?.fail24h ?? 0), 0),
          fail24: provs.reduce((a, p) => a + (p.health?.fail24h ?? 0), 0),
          health: String(s?.smoke?.overall ?? '').toUpperCase() || '—',
          live: provs.filter((p) => p.policy?.enabled && p.state === 'ready').length,
          total: provs.length,
        });
      } catch { /* keep last known values */ }
    };
    void load();
    const t = setInterval(() => void load(), 30000);
    return () => clearInterval(t);
  }, []);
  return stats;
}

/** Which data environment this deployment talks to. A preview or a local run says so on screen, so it can
 *  never be mistaken for the live one; production shows nothing extra. */
function useDataEnv() {
  const [env, setEnv] = useState<{ stage?: string; dbName?: string; isolated?: boolean; forced?: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/api/status');
        const j = (await r.json().catch(() => null)) as { data?: { stage?: string; dbName?: string; isolated?: boolean; forced?: boolean } } | null;
        if (alive && j?.data) setEnv(j.data);
      } catch { /* the badge stays absent rather than guessing */ }
    };
    void load();
    return () => { alive = false; };
  }, []);
  return env;
}

export function Header() {
  const [loggingOut,setLoggingOut]=useState(false);
  const [logoutError,setLogoutError]=useState('');
  const logout=async()=>{setLoggingOut(true);setLogoutError('');try{await logoutSession();}catch(e){setLogoutError(e instanceof Error?e.message:'Logout failed');setLoggingOut(false);}};
  const wake = useWake();
  const state = useHud();
  const real = useRealStats();
  const dataEnv = useDataEnv();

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
    <header className="relative z-10 hud-panel corner-brackets px-2.5 py-1.5 sm:px-3 sm:py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 sm:gap-3 overflow-hidden">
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
            <h1 onClick={() => { window.location.hash = 'home'; }} className="cursor-pointer font-orbitron font-bold text-[12px] sm:text-base tracking-widest text-[var(--primary)] glow-text">
              Jarvis OS V 3.6.9
            </h1>
            <span id="sysAlertBadge" className={`font-mono-tech text-[9px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded border tracking-wider ${badgeTone}`}>{badgeLabel}</span>
            {dataEnv?.isolated && (
              <span
                id="sysDataEnvBadge"
                title={`This deployment uses ${dataEnv.stage ?? 'a separate'} data in its own database (${dataEnv.dbName ?? 'separate'}). Nothing here reads or writes the production data.`}
                className="font-mono-tech text-[9px] sm:text-xs px-1.5 sm:px-2 py-0.5 rounded border tracking-wider bg-[rgba(var(--accent-rgb),0.18)] border-[var(--accent)] text-[var(--accent)]"
              >
                {String(dataEnv.stage ?? 'PREVIEW').toUpperCase()} DATA
              </span>
            )}
            <button type="button" aria-label={loggingOut?'Logging out':'Log out'} title={loggingOut?'Logging out':'Log out'} disabled={loggingOut} onClick={()=>void logout()}
              className="shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-red-500 bg-red-950/70 text-red-400 hover:bg-red-800 hover:text-white flex items-center justify-center disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-300">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M12 2v10M6 5a9 9 0 1 0 12 0"/></svg>
            </button>
            <KillSwitch />
            {wake.status === 'listening' && <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded border border-[var(--primary)] text-[var(--primary)] tracking-wider">WAKE: LISTENING</span>}
          </div>
          <p className="hidden lg:block font-mono-tech text-[9px] sm:text-[10px] text-[var(--text-dim)] tracking-wider leading-tight whitespace-nowrap">
            {COPY.tagline}
          </p>
        </div>
      </div>

      {/* Real stats, tiered by width so the row never overflows: UPTIME+HEALTH
          from xl up, REQ 24H and PROVIDERS join on wide screens. Nothing scrolls. */}
      <div className="hidden xl:flex shrink-0 flex-nowrap items-center gap-3 font-mono-tech text-[11px] text-[var(--text-dim)]">
        <div title="Session uptime (real)">
          UPTIME: <span id="sysUptime" className="text-[var(--primary)]">{state.uptime}</span>
        </div>
        <div className="hidden 2xl:block" title="Real provider calls in the last 24 hours, failures in brackets">
          REQ 24H: <span className={real && real.fail24 > 0 ? 'text-[var(--warn)]' : 'text-[var(--primary)]'}>{real ? `${real.req24} (${real.fail24}f)` : '—'}</span>
        </div>
        <div title="Verdict of the last real provider smoke test">
          HEALTH: <span className={real?.health === 'GREEN' ? 'text-[var(--ok)]' : real?.health === 'RED' ? 'text-[var(--danger)]' : 'text-[var(--warn)]'}>{real?.health ?? '—'}</span>
        </div>
        <div className="hidden 2xl:block" title="Providers enabled and ready, out of all configured providers">
          PROVIDERS: <span className="text-[var(--primary)]">{real ? `${real.live}/${real.total}` : '—'}</span>
        </div>
      </div>

      <div className="flex shrink-0 flex-nowrap items-center gap-2 ml-auto">
        <NotificationCenter />
        <BrainSelector />

        <div className="hidden lg:flex items-center gap-1.5 self-center" role="group" aria-label="HUD colour">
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
