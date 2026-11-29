import { useEffect, useRef, useState } from 'react';
import { executeCommand, toggleMicrophone } from '../lib/jarvis';
import { micBars } from '../lib/voice';
import { useWake, wakeSupported } from '../lib/wake';
import { useHud } from '../lib/store';

const QUICK = ['status', 'scan', 'alert', 'help'];
const LEVEL_CLASS: Record<string, string> = {
  info: 'text-[var(--primary)]',
  warn: 'text-[var(--accent)]',
  alert: 'text-[#ff2a55] font-bold',
  jarvis: 'text-white font-semibold',
};

function Wave({ on }: { on: boolean }) {
  const [bars, setBars] = useState<number[]>([]);
  useEffect(() => {
    if (!on) { setBars([]); return; }
    const t = setInterval(() => setBars(micBars()), 70);
    return () => clearInterval(t);
  }, [on]);
  if (!on) return null;
  return (
    <div aria-label="live microphone level" className="flex items-end gap-[2px] h-7 px-1">
      {(bars.length ? bars : Array(24).fill(0)).map((b, i) => (
        <span key={i} className="flex-1 rounded-sm bg-[var(--primary)]" style={{ height: `${Math.max(6, b * 100)}%`, opacity: 0.4 + b * 0.6 }} />
      ))}
    </div>
  );
}

export function HomeChat() {
  const state = useHud();
  const wake = useWake();
  const [value, setValue] = useState('');
  const micOn = state.micState !== 'DISCONNECTED';
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [state.terminal]);

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">01 // JARVIS CHAT</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">commands and questions</span>
      </div>
      <div ref={log} aria-live="polite" className="terminal-scroll h-[190px] overflow-y-auto bg-black/45 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[11px] space-y-1 leading-relaxed">
        {state.terminal.map((e) => (
          <div key={e.id}>
            <span className="text-[var(--text-dim)]">[{e.ts}]</span> <span className={LEVEL_CLASS[e.level] ?? LEVEL_CLASS.info}>{e.text}</span>
          </div>
        ))}
      </div>
      <Wave on={micOn} />
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          const raw = value.trim();
          if (!raw) return;
          setValue('');
          executeCommand(raw);
        }}
        className="flex items-center gap-2"
      >
        <div className="flex items-center flex-1 bg-black/50 border border-[rgba(var(--primary-rgb),0.35)] focus-within:border-[var(--primary)] rounded-lg px-3 py-1.5">
          <span className="font-mono-tech text-xs text-[var(--primary)] mr-2">JARVIS&gt;</span>
          <input id="commandInput" type="text" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ask or give a directive..." className="w-full bg-transparent border-none outline-none font-mono-tech text-xs text-[var(--text-main)] placeholder-[var(--text-dim)]" />
        </div>
        <button type="button" id="homeMic" aria-pressed={micOn} onClick={() => void toggleMicrophone()} title="Tap to talk. Tap again to send what you said. The browser asks for microphone permission the first time." className={`hud-btn px-3 py-1.5 font-orbitron text-xs font-bold tracking-wider ${micOn ? 'active' : ''}`}>{micOn ? 'MIC: STOP' : 'MIC'}</button>
        <button type="submit" className="hud-btn px-3 py-1.5 font-orbitron text-xs font-bold tracking-wider">EXEC</button>
      </form>
      <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] tracking-widest">
        <a href="#settings" className="hud-btn px-2 py-1" title="Wake word is switched on in SETTINGS">WAKE WORD: {wake.status === 'listening' ? 'LISTENING' : wakeSupported() ? 'OFF (SETTINGS)' : 'NOT SUPPORTED'}</a>
        {QUICK.map((c) => (
          <button key={c} type="button" onClick={() => executeCommand(c)} className="hud-btn px-2 py-1">{c.toUpperCase()}</button>
        ))}
      </div>
    </div>
  );
}
