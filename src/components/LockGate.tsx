import { useEffect, useState, type ReactNode } from 'react';
import { checkSession, getIdleMinutes, login, lockNow } from '../lib/projects';

type Phase = 'checking' | 'locked' | 'open';

const VOICE_KEY = 'jarvis_lock_voice';
const voiceOn = (): boolean => { try { return localStorage.getItem(VOICE_KEY) !== 'off'; } catch { return true; } };

/** Browser voice only: the server voice needs a session, and there is none on the lock screen. */
function say(text: string, alarm = false): void {
  if (!voiceOn() || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang.includes('en-GB') && /male|daniel|arthur|oliver|george/i.test(x.name)) ?? voices.find((x) => x.lang.includes('en-GB')) ?? voices.find((x) => x.lang.startsWith('en'));
  if (v) u.voice = v;
  u.rate = alarm ? 0.92 : 0.98;
  u.pitch = alarm ? 0.7 : 0.85;
  window.speechSynthesis.speak(u);
}

const CSS = `
@keyframes jv-spin { to { transform: rotate(360deg); } }
@keyframes jv-spin-r { to { transform: rotate(-360deg); } }
@keyframes jv-pulse { 0%,100% { opacity: .55; transform: scale(.94); } 50% { opacity: 1; transform: scale(1.06); } }
@keyframes jv-scan { 0% { transform: translateY(-110%); } 100% { transform: translateY(110%); } }
@keyframes jv-shake { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-8px); } 40% { transform: translateX(8px); } 60% { transform: translateX(-5px); } 80% { transform: translateX(5px); } }
@keyframes jv-flash { 0%,100% { opacity: .15; } 50% { opacity: .45; } }
.jv-ring { transform-origin: 100px 100px; }
.jv-a { animation: jv-spin 22s linear infinite; }
.jv-b { animation: jv-spin-r 14s linear infinite; }
.jv-c { animation: jv-spin 8s linear infinite; }
.jv-core { transform-origin: 100px 100px; animation: jv-pulse 2.4s ease-in-out infinite; }
.jv-def .jv-a { animation-duration: 3s; } .jv-def .jv-b { animation-duration: 2s; } .jv-def .jv-c { animation-duration: 1s; } .jv-def .jv-core { animation-duration: .6s; }
@media (prefers-reduced-motion: reduce) { .jv-a,.jv-b,.jv-c,.jv-core,.jv-shake,.jv-scanline,.jv-flash { animation: none !important; } }
`;

function Reactor({ red }: { red: boolean }) {
  const c = red ? '#ff2a45' : 'var(--primary)';
  return (
    <svg viewBox="0 0 200 200" className={`w-52 h-52 ${red ? 'jv-def' : ''}`} aria-hidden="true">
      <defs>
        <radialGradient id="jvg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff" stopOpacity=".95" />
          <stop offset="35%" stopColor={c} stopOpacity=".9" />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="jv-ring jv-a"><circle cx="100" cy="100" r="92" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 7" opacity=".7" /><path d="M100 4 v10 M100 186 v10 M4 100 h10 M186 100 h10" stroke={c} strokeWidth="3" /></g>
      <g className="jv-ring jv-b"><circle cx="100" cy="100" r="76" fill="none" stroke={c} strokeWidth="5" strokeDasharray="60 22 18 22" opacity=".85" /></g>
      <g className="jv-ring jv-c"><circle cx="100" cy="100" r="58" fill="none" stroke={c} strokeWidth="2" strokeDasharray="30 14" opacity=".9" /></g>
      <circle cx="100" cy="100" r="44" fill="none" stroke={c} strokeWidth="1" opacity=".5" />
      <g className="jv-ring">{[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d="M100 62 L112 82 L88 82 Z" fill={c} opacity=".35" transform={`rotate(${a} 100 100)`} />)}</g>
      <circle className="jv-core" cx="100" cy="100" r="30" fill="url(#jvg)" />
      <circle cx="100" cy="100" r="9" fill="#fff" opacity=".9" />
    </svg>
  );
}


export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [defense, setDefense] = useState(false);
  const [mute, setMute] = useState(() => !voiceOn());
  const [greeted, setGreeted] = useState(false);

  useEffect(() => {
    document.body.setAttribute('data-theme', 'astral');
    void checkSession().then((result) => setPhase(result === 'ok' ? 'open' : 'locked'));
  }, []);

  useEffect(() => {
    if (phase !== 'locked' || greeted) return;
    const go = () => { setGreeted(true); say('Identify yourself, or else.'); };
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); };
  }, [phase, greeted]);

  useEffect(() => {
    if (!defense) return;
    const t = window.setTimeout(() => { setDefense(false); document.body.setAttribute('data-theme', 'astral'); }, 8000);
    return () => window.clearTimeout(t);
  }, [defense]);

  useEffect(() => {
    if (phase !== 'open') return;
    let timer = window.setTimeout(() => void lockNow(), getIdleMinutes() * 60_000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void lockNow(), getIdleMinutes() * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [phase]);

  if (phase === 'open') return <>{children}</>;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-6"
      style={{ background: defense ? 'radial-gradient(circle at 50% 40%, #4a0610 0%, #12020a 72%)' : 'radial-gradient(circle at 50% 40%, #1a1240 0%, #07050f 70%)', transition: 'background .4s' }}
    >
      <style>{CSS}</style>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="jv-scanline absolute left-0 right-0 h-24" style={{ background: `linear-gradient(transparent, ${defense ? 'rgba(255,42,69,.14)' : 'rgba(var(--primary-rgb),.10)'}, transparent)`, animation: `jv-scan ${defense ? 1.4 : 5}s linear infinite` }} />
        {defense && <div className="jv-flash absolute inset-0" style={{ background: '#ff0022', animation: 'jv-flash .7s ease-in-out infinite' }} />}
      </div>
      <button type="button" aria-label={mute ? 'Unmute lock screen voice' : 'Mute lock screen voice'} className="absolute top-3 right-3 font-mono-tech text-[10px] tracking-widest border border-[rgba(var(--primary-rgb),0.4)] rounded px-2 py-1 text-[var(--text-dim)]" onClick={() => { const next = !mute; setMute(next); try { localStorage.setItem(VOICE_KEY, next ? 'off' : 'on'); } catch { /* ignore */ } if (next) window.speechSynthesis?.cancel(); }}>VOICE {mute ? 'OFF' : 'ON'}</button>
      <form
        className={`relative w-full max-w-sm flex flex-col gap-4 items-center text-center ${defense ? 'jv-shake' : ''}`}
        style={defense ? { animation: 'jv-shake .5s' } : undefined}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!code.trim() || busy) return;
          setBusy(true);
          setMessage('');
          const result = await login(code);
          setBusy(false);
          if (result === 'ok') {
            window.location.reload();
          } else {
            if (result === 'bad') { setDefense(true); document.body.setAttribute('data-theme', 'combat'); say('Intruder detected. Defense mode engaged.', true); }
            setMessage(result === 'bad' ? 'ACCESS DENIED . DEFENSE MODE' : result === 'limited' ? 'TOO MANY ATTEMPTS, WAIT A FEW MINUTES' : 'LINK UNAVAILABLE, TRY AGAIN');
            setCode('');
          }
        }}
      >
        <Reactor red={defense} />
        <div className="font-orbitron text-2xl font-bold tracking-[0.35em]" style={{ color: defense ? '#ff2a45' : 'var(--primary)' }}>J.A.R.V.I.S.</div>
        <div className="font-mono-tech text-[11px] tracking-widest text-[var(--text-dim)]">
          {phase === 'checking' ? 'VERIFYING...' : defense ? 'DEFENSE MODE . INTRUDER' : 'IDENTIFY YOURSELF, SIR'}
        </div>
        {phase === 'locked' && (
          <>
            <input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="passcode"
              className="w-full bg-black/40 border border-[rgba(var(--primary-rgb),0.4)] rounded-lg px-3 py-2.5 font-mono-tech text-sm text-center tracking-widest text-[var(--text-main)] outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.5)] py-2.5 font-mono-tech text-xs tracking-[0.3em] text-[var(--primary)]"
            >
              {busy ? 'CHECKING' : 'ENTER'}
            </button>
            <div className="font-mono-tech text-[11px] tracking-widest text-[var(--alert)] min-h-[1em]">{message}</div>
          </>
        )}
      </form>
    </div>
  );
}
