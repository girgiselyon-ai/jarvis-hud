import { useEffect, useState, type ReactNode } from 'react';
import { checkSession, getIdleMinutes, login, lockNow } from '../lib/projects';

type Phase = 'checking' | 'locked' | 'open';

export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.body.setAttribute('data-theme', 'astral');
    void checkSession().then((result) => setPhase(result === 'ok' ? 'open' : 'locked'));
  }, []);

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
      style={{ background: 'radial-gradient(circle at 50% 40%, #1a1240 0%, #07050f 70%)' }}
    >
      <form
        className="w-full max-w-sm flex flex-col gap-4 items-center text-center"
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
            setMessage(result === 'bad' ? 'ACCESS DENIED' : result === 'limited' ? 'TOO MANY ATTEMPTS, WAIT A FEW MINUTES' : 'LINK UNAVAILABLE, TRY AGAIN');
            setCode('');
          }
        }}
      >
        <div className="font-orbitron text-2xl font-bold tracking-[0.35em] text-[var(--primary)]">J.A.R.V.I.S.</div>
        <div className="font-mono-tech text-[11px] tracking-widest text-[var(--text-dim)]">
          {phase === 'checking' ? 'VERIFYING...' : 'IDENTIFY YOURSELF, SIR'}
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
