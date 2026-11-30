import { useEffect, useState } from 'react';
import { createOwner, recoverOwner } from '../lib/setup';
import { say, setVoice, voiceOn } from '../lib/lockvoice';

const CSS = `
@keyframes fr-spin { to { transform: rotate(360deg); } }
@keyframes fr-spin-r { to { transform: rotate(-360deg); } }
@keyframes fr-pulse { 0%,100% { opacity: .5; transform: scale(.94); } 50% { opacity: 1; transform: scale(1.05); } }
@keyframes fr-scan { 0% { transform: translateY(-110%); } 100% { transform: translateY(110%); } }
@media (prefers-reduced-motion: reduce) { .fr-a,.fr-b,.fr-core { animation: none !important; } }
`;

function Rings() {
  const c = 'var(--primary)';
  return (
    <svg viewBox="0 0 200 200" className="w-32 h-32" aria-hidden="true">
      <circle cx="100" cy="100" r="86" fill="none" stroke={c} strokeWidth="1" opacity=".35" strokeDasharray="4 10" className="fr-a" style={{ transformOrigin: '100px 100px', animation: 'fr-spin 30s linear infinite' }} />
      <circle cx="100" cy="100" r="66" fill="none" stroke={c} strokeWidth="1.2" opacity=".55" strokeDasharray="26 8" className="fr-b" style={{ transformOrigin: '100px 100px', animation: 'fr-spin-r 18s linear infinite' }} />
      <circle cx="100" cy="100" r="16" fill={c} opacity=".85" className="fr-core" style={{ transformOrigin: '100px 100px', animation: 'fr-pulse 2.6s ease-in-out infinite' }} />
    </svg>
  );
}

const field = 'w-full bg-black/40 border border-[rgba(var(--primary-rgb),0.4)] rounded-lg px-3 py-2.5 font-mono-tech text-sm text-[var(--text-main)] outline-none';
const label = 'font-mono-tech text-[10px] tracking-[0.25em] text-[var(--text-dim)]';

/** Shown once, before the lock screen, when this instance has no owner yet. */
export function FirstRunSetup({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'create' | 'recover'>('create');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [newPass, setNewPass] = useState('');
  const [recovery, setRecovery] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [step, setStep] = useState<'code' | 'account'>('code');
  const finish = (toConnect: boolean) => { if (toConnect) window.location.hash = 'settings/companion'; onDone(); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mute, setMute] = useState(() => !voiceOn());
  const [greeted, setGreeted] = useState(false);

  // Same voice as the lock screen: it greets on the first interaction, never before.
  useEffect(() => {
    if (greeted) return;
    const go = () => { setGreeted(true); say('First run. This instance has no owner yet. Choose your own passcode, sir.'); };
    window.addEventListener('pointerdown', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); };
  }, [greeted]);

  useEffect(() => {
    if (recovery) say('Write this recovery code down. It is shown once.');
  }, [recovery]);

  const submitCreate = async () => {
    setError('');
    if (pass !== confirm) { setError('The two passcodes do not match.'); return; }
    setBusy(true);
    const r = await createOwner(name, pass);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setRecovery(r.recoveryCode);
  };

  const submitRecover = async () => {
    setError('');
    setBusy(true);
    const r = await recoverOwner(code, newPass);
    setBusy(false);
    if (!r.ok) { setError(r.error ?? 'Recovery was refused.'); return; }
    // The code that was just used is spent. Show the replacement once before going in.
    if (r.recoveryCode) { setSaved(false); setRecovery(r.recoveryCode); return; }
    onDone();
  };

  return (
    <div className="fixed inset-0 flex items-start sm:items-center justify-center p-4 sm:p-6 overflow-y-auto" style={{ background: 'radial-gradient(circle at 50% 35%, #1a1240 0%, #07050f 70%)' }}>
      <style>{CSS}</style>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute left-0 right-0 h-24" style={{ background: 'linear-gradient(transparent, rgba(var(--primary-rgb),.10), transparent)', animation: 'fr-scan 5s linear infinite' }} />
      </div>
      <button type="button" aria-label={mute ? 'Unmute voice' : 'Mute voice'} className="absolute top-3 right-3 font-mono-tech text-[10px] tracking-widest border border-[rgba(var(--primary-rgb),0.4)] rounded px-2 py-1 text-[var(--text-dim)]" onClick={() => { const next = !mute; setMute(next); setVoice(!next); }}>VOICE {mute ? 'OFF' : 'ON'}</button>
      <div className="relative w-full max-w-md flex flex-col gap-4 items-center text-center py-6">
        <Rings />
        <div className="font-orbitron text-xl sm:text-2xl font-bold tracking-[0.3em]" style={{ color: 'var(--primary)' }}>J.A.R.V.I.S.</div>
        <div className="font-mono-tech text-[11px] tracking-widest text-[var(--text-dim)]">
          {recovery && step === 'account' ? 'FIRST ACCOUNT . OPTIONAL' : recovery ? 'WRITE THIS DOWN . IT IS SHOWN ONCE' : mode === 'create' ? 'FIRST RUN . THIS INSTANCE HAS NO OWNER YET' : 'RECOVERY . SET A NEW PASSCODE'}
        </div>

        {recovery && step === 'account' ? (
          <>
            <div className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.45)] bg-black/50 px-4 py-4 text-left flex flex-col gap-2">
              <div className={label}>CONNECT YOUR FIRST ACCOUNT</div>
              <div className="font-mono-tech text-[11px] leading-relaxed text-[var(--text-main)]">
                JARVIS uses your own Google account for Drive, mail and calendar. Nothing is connected yet and nothing is connected from this screen.
                You press Connect yourself in SETTINGS, then DEVICES &amp; ACCESS, sign in at Google and approve each permission there.
              </div>
              <div className="font-mono-tech text-[10px] leading-relaxed text-[var(--text-dim)]">You can skip this and connect later. JARVIS works without it, with Drive and mail shown as NOT CONNECTED.</div>
            </div>
            <button type="button" onClick={() => finish(true)} className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.5)] py-2.5 font-mono-tech text-xs tracking-[0.3em] text-[var(--primary)]">ENTER AND OPEN CONNECT</button>
            <button type="button" onClick={() => finish(false)} className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)] underline">skip for now</button>
          </>
        ) : recovery ? (
          <>
            <div className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.45)] bg-black/50 px-4 py-5">
              <div className={label}>RECOVERY CODE</div>
              <div className="font-mono-tech text-lg sm:text-xl tracking-[0.18em] text-[var(--primary)] break-all mt-2">{recovery}</div>
            </div>
            <div className="font-mono-tech text-[11px] leading-relaxed text-[var(--text-dim)] text-left">
              Keep it somewhere safe. It is the only way back in without the passcode, and it is stored only as a hash, so nobody can read it back for you.
              If it is lost too, the instance has to be reset by whoever runs the server. There is no hidden bypass.
            </div>
            <label className="flex items-center gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              I have written the recovery code down
            </label>
            <button type="button" disabled={!saved} onClick={() => setStep('account')} className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.5)] py-2.5 font-mono-tech text-xs tracking-[0.3em] text-[var(--primary)] disabled:opacity-40">
              NEXT
            </button>
          </>
        ) : mode === 'create' ? (
          <form className="w-full flex flex-col gap-3 text-left" onSubmit={(e) => { e.preventDefault(); void submitCreate(); }}>
            <div className="flex flex-col gap-1">
              <span className={label}>YOUR NAME (THE OWNER OF THIS INSTANCE)</span>
              <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="your name" autoComplete="name" />
            </div>
            <div className="flex flex-col gap-1">
              <span className={label}>YOUR PASSCODE (AT LEAST 8 CHARACTERS)</span>
              <input className={field} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="passcode" autoComplete="new-password" />
            </div>
            <div className="flex flex-col gap-1">
              <span className={label}>CONFIRM PASSCODE</span>
              <input className={field} type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="same passcode again" autoComplete="new-password" />
            </div>
            <div className="font-mono-tech text-[10px] leading-relaxed text-[var(--text-dim)]">
              Your passcode is stored only as a hash. It is never shown, logged or sent anywhere. You connect your own accounts after this, one Connect at a time.
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.5)] py-2.5 font-mono-tech text-xs tracking-[0.3em] text-[var(--primary)] disabled:opacity-40">
              {busy ? 'CREATING' : 'CREATE MY INSTANCE'}
            </button>
            <button type="button" onClick={() => { setMode('recover'); setError(''); }} className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)] underline">
              I already have a recovery code
            </button>
          </form>
        ) : (
          <form className="w-full flex flex-col gap-3 text-left" onSubmit={(e) => { e.preventDefault(); void submitRecover(); }}>
            <div className="flex flex-col gap-1">
              <span className={label}>RECOVERY CODE</span>
              <input className={field} value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" />
            </div>
            <div className="flex flex-col gap-1">
              <span className={label}>NEW PASSCODE (AT LEAST 8 CHARACTERS)</span>
              <input className={field} type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="new passcode" autoComplete="new-password" />
            </div>
            <button type="submit" disabled={busy} className="w-full rounded-lg border border-[rgba(var(--primary-rgb),0.5)] py-2.5 font-mono-tech text-xs tracking-[0.3em] text-[var(--primary)] disabled:opacity-40">
              {busy ? 'CHECKING' : 'SET NEW PASSCODE'}
            </button>
            <button type="button" onClick={() => { setMode('create'); setError(''); }} className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)] underline">
              back to first-run setup
            </button>
          </form>
        )}

        <div className="font-mono-tech text-[11px] tracking-widest text-[var(--alert)] min-h-[1em]">{error}</div>
      </div>
    </div>
  );
}
