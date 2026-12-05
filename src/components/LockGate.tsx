import { useEffect, useState, type ReactNode } from 'react';
import { checkSession, getIdleMinutes, login, lockNow } from '../lib/projects';
import { setupNeeded } from '../lib/setup';
import { FirstRunSetup } from './FirstRunSetup';
import { say, setVoice, voiceOn as voiceIsOn } from '../lib/lockvoice';
import { initHudTheme } from '../lib/hudActions';
import { JarvisCore } from './JarvisCore';

type Phase = 'checking' | 'locked' | 'open' | 'setup';

const voiceOn = () => voiceIsOn();

const CSS = `
@keyframes jv-scan { 0% { transform: translateY(-110%); } 100% { transform: translateY(110%); } }
@keyframes jv-shake { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-8px); } 40% { transform: translateX(8px); } 60% { transform: translateX(-5px); } 80% { transform: translateX(5px); } }
@keyframes jv-flash { 0%,100% { opacity: .15; } 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .jv-shake,.jv-scanline,.jv-flash { animation: none !important; } }
`;

export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [defense, setDefense] = useState(false);
  const [mute, setMute] = useState(() => !voiceOn());
  const [greeted, setGreeted] = useState(false);

  useEffect(() => {
    initHudTheme();
    const preview = new URLSearchParams(window.location.search).get('setup') === '1';
    if (preview) { setPhase('setup'); return; }
    void setupNeeded().then((needs) => {
      if (needs) { setPhase('setup'); return; }
      void checkSession().then((result) => setPhase(result === 'ok' ? 'open' : 'locked'));
    });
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
    const t = window.setTimeout(() => { setDefense(false); initHudTheme(); }, 8000);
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
  if (phase === 'setup') return <FirstRunSetup onDone={() => window.location.reload()} />;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-6"
      style={{ background: defense ? 'radial-gradient(circle at 50% 40%, #4a0610 0%, #12020a 72%)' : 'radial-gradient(circle at 50% 40%, #1a1240 0%, #07050f 70%)', transition: 'background .4s' }}
    >
      <style>{CSS}</style>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="jv-scanline absolute left-0 right-0 h-24" style={{ background: `linear-gradient(transparent, ${defense ? 'rgba(255,42,69,.14)' : 'rgba(var(--primary-rgb),.10)'}, transparent)`, animation: `jv-scan ${defense ? 1.4 : 5}s linear infinite` }} />
        {defense && <div className="jv-flash absolute inset-0" style={{ background: 'var(--danger)', animation: 'jv-flash .7s ease-in-out infinite' }} />}
      </div>
      <button type="button" aria-label={mute ? 'Unmute lock screen voice' : 'Mute lock screen voice'} className="absolute top-3 right-3 font-mono-tech text-[10px] tracking-widest border border-[rgba(var(--primary-rgb),0.4)] rounded px-2 py-1 text-[var(--text-dim)]" onClick={() => { const next = !mute; setMute(next); setVoice(!next); setVoice(!next); }}>VOICE {mute ? 'OFF' : 'ON'}</button>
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
        <JarvisCore size={224} tone={defense ? 'danger' : 'primary'} state={defense ? 'working' : 'idle'} />
        <div className="font-orbitron text-2xl font-bold tracking-[0.35em]" style={{ color: defense ? 'var(--danger)' : 'var(--primary)' }}>J.A.R.V.I.S.</div>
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
