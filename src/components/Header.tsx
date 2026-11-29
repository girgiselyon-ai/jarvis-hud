import { useEffect, useState } from 'react';
import { useActivity } from '../lib/activity';
import { useHud } from '../lib/store';

export function Header() {
  const hud = useHud();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const act = useActivity();
  const label = act.thinking ? 'THINKING' : hud.coreState === 'SPEAKING' ? 'SPEAKING' : hud.coreState === 'LISTENING' ? 'LISTENING' : 'READY';
  return (
    <header className="relative z-10 hud-panel px-4 py-2.5 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="w-2.5 h-2.5 rounded-full bg-[var(--primary)] shadow-[0_0_10px_var(--primary)]" />
        <h1 className="font-orbitron font-bold text-base tracking-[0.3em] text-[var(--primary)]">JARVIS</h1>
        <span className="font-mono-tech text-[10px] tracking-widest px-2 py-0.5 rounded-full border border-[rgba(var(--primary-rgb),0.4)] text-[var(--primary)]">{label}</span>
      </div>
      <div className="text-right font-mono-tech">
        <div className="text-sm font-bold text-[var(--primary)] leading-tight">{now.toTimeString().slice(0, 8)}</div>
        <div className="text-[10px] text-[var(--text-dim)] tracking-widest uppercase">{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
      </div>
    </header>
  );
}
