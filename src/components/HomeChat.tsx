import { useEffect, useRef, useState } from 'react';
import { executeCommand, toggleMicrophone } from '../lib/jarvis';
import { micBars } from '../lib/voice';
import { useWake, wakeSupported } from '../lib/wake';
import { useHud } from '../lib/store';
import { listRegistry, useProjects, type RegistryItem } from '../lib/projects';
import { showDrive } from '../lib/driveShow';
import { decideRun, mostUsed, runItem, slug, usePendingRun } from '../lib/launcher';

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
  useProjects();
  const pend = usePendingRun();
  const [menu, setMenu] = useState(false);
  const all = listRegistry().filter((i) => i.kind === 'skill' || i.kind === 'agent');
  const ready = all.filter((i) => i.status === 'approved');
  const slash = value.startsWith('/');
  const term = slash ? value.slice(1).split(/\s/)[0].toLowerCase() : '';
  const typingName = slash && !/\s/.test(value);
  const matches = (menu && !slash ? all : typingName ? all.filter((i) => slug(i.name).includes(slug(term)) || i.name.toLowerCase().includes(term)) : []).sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved'));
  const showMenu = menu || typingName;
  const pick = (i: RegistryItem) => { if (i.status !== 'approved') return; setValue(`/${slug(i.name)} `); setMenu(false); document.getElementById('commandInput')?.focus(); };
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
      <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px]" aria-label="quick run">
        <span className="tracking-widest text-[var(--primary)]">QUICK RUN</span>
        {ready.length === 0 && <span className="text-[var(--text-dim)]">No approved skills or agents yet. Add and approve them in AGENTS &amp; SKILLS.</span>}
        {mostUsed(ready).map((i) => (
          <button key={i.id} type="button" onClick={() => setValue(`/${slug(i.name)} `)} className="hud-btn px-2 py-1" title={i.description}>/{slug(i.name)} <span className="text-[var(--text-dim)]">{i.kind === 'agent' ? 'AGENT' : 'SKILL'}</span></button>
        ))}
      </div>
      <div ref={log} aria-live="polite" className="terminal-scroll h-[190px] overflow-y-auto bg-black/45 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[11px] space-y-1 leading-relaxed">
        {state.terminal.map((e) => (
          <div key={e.id}>
            <span className="text-[var(--text-dim)]">[{e.ts}]</span> <span className={LEVEL_CLASS[e.level] ?? LEVEL_CLASS.info}>{e.text}</span>
          </div>
        ))}
      </div>
      <Wave on={micOn} />
      {pend && (
        <div className="border border-[var(--accent)] rounded-lg p-2.5 font-mono-tech text-[11px] flex flex-col gap-1.5" role="alertdialog" aria-label="agent approval">
          <b className="text-[var(--accent)] tracking-widest">APPROVE AGENT RUN</b>
          <span>Agent "{pend.item.name}" will send exactly this text to {pend.provider} {pend.model ?? ''} (est ${pend.estUsd ?? '?'}): <i>{pend.text.slice(0, 300)}</i></span>
          <span className="text-[var(--text-dim)]">{pend.reason}. Fingerprint {pend.fingerprint.slice(0, 12)}</span>
          <div className="flex gap-2"><button type="button" className="hud-btn px-2 py-1" onClick={() => void decideRun(true)}>APPROVE</button><button type="button" className="hud-btn px-2 py-1" onClick={() => void decideRun(false)}>REJECT</button></div>
        </div>
      )}
      {showMenu && (
        <div className="border border-[rgba(var(--primary-rgb),0.5)] rounded-lg p-2 font-mono-tech text-[11px] bg-black/80 max-h-[200px] overflow-y-auto" role="listbox" aria-label="skills and agents">
          {matches.length === 0 && <span className="text-[var(--text-dim)]">Nothing matches.</span>}
          {(['agent', 'skill'] as const).map((k) => matches.some((i) => i.kind === k) && (
            <div key={k}>
              <div className="text-[9px] tracking-widest text-[var(--text-dim)] mt-1">{k === 'agent' ? 'AGENTS' : 'SKILLS'}</div>
              {matches.filter((i) => i.kind === k).map((i) => {
                const ok = i.status === 'approved';
                return (
                  <button key={i.id} type="button" role="option" aria-selected={false} disabled={!ok} onClick={() => pick(i)} className={`w-full flex justify-between px-2 py-1 rounded text-left ${ok ? 'hover:bg-[rgba(var(--primary-rgb),0.15)]' : 'opacity-45'}`}>
                    <span>/{slug(i.name)} <span className="text-[var(--text-dim)]">{i.description.slice(0, 50)}</span></span>
                    <span className={ok ? 'text-[var(--text-dim)]' : 'text-[var(--accent)]'}>{ok ? 'APPROVED' : 'DRAFT, approve first'}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          const raw = value.trim();
          if (!raw) return;
          setValue(''); setMenu(false);
          const sh = raw.match(/^\/(files|ls|open|show)\s*([\s\S]*)$/i);
          if (sh) { void showDrive(sh[1].toLowerCase() === 'open' || sh[1].toLowerCase() === 'show' ? sh[2] : ''); return; }
          const m = raw.match(/^\/(\S+)\s*([\s\S]*)$/);
          if (m) {
            const it = all.find((i) => slug(i.name) === slug(m[1]));
            if (it) { void runItem(it, m[2]); return; }
          }
          executeCommand(raw);
        }}
        className="flex items-center gap-2"
      >
        <div className="flex items-center flex-1 min-w-0 bg-black/50 border border-[rgba(var(--primary-rgb),0.35)] focus-within:border-[var(--primary)] rounded-lg px-3 py-1.5">
          <span className="font-mono-tech text-xs text-[var(--primary)] mr-2">JARVIS&gt;</span>
          <input id="commandInput" type="text" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ask or give a directive..." className="w-full bg-transparent border-none outline-none font-mono-tech text-xs text-[var(--text-main)] placeholder-[var(--text-dim)]" />
        </div>
        <button type="button" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={`hud-btn whitespace-nowrap px-2 py-1.5 font-orbitron text-xs font-bold tracking-wider ${menu ? 'active' : ''}`} title="Run an approved skill or agent. You can also type /">RUN ▾</button>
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
