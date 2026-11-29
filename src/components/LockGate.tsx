import { useEffect, useState, type ReactNode } from 'react';
import { authHeaders, clearPasscode, storedPasscode } from '../lib/projects';

type Phase = 'checking' | 'locked' | 'open';

async function verify(): Promise<'ok' | 'bad' | 'error'> {
  try {
    const response = await fetch('/api/auth', { headers: authHeaders() });
    if (response.ok) return 'ok';
    return response.status === 401 ? 'bad' : 'error';
  } catch {
    return 'error';
  }
}

export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('checking');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.body.setAttribute('data-theme', 'astral');
    if (!storedPasscode()) {
      setPhase('locked');
      return;
    }
    void verify().then((result) => {
      if (result === 'ok') setPhase('open');
      else {
        if (result === 'bad') clearPasscode();
        setPhase('locked');
      }
    });
  }, []);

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
          try {
            window.localStorage.setItem('jarvis.passcode.v1', code.trim());
          } catch {
            /* ignore */
          }
          const result = await verify();
          setBusy(false);
          if (result === 'ok') {
            window.location.reload();
          } else {
            clearPasscode();
            setMessage(result === 'bad' ? 'ACCESS DENIED' : 'LINK UNAVAILABLE, TRY AGAIN');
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
