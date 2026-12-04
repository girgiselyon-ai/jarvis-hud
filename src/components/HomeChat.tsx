import { useEffect, useRef, useState } from 'react';
import { executeCommand, startVoiceLoop, stopVoiceLoop } from '../lib/jarvis';
import { micBars } from '../lib/voice';
import { useWake, wakeSupported } from '../lib/wake';
import { useHud } from '../lib/store';
import { activeConversation, listRegistry, useProjects, type RegistryItem } from '../lib/projects';
import { Markdown } from './Markdown';
import { ATTACH_ACCEPT, isText, setPendingImages, shareText, storeAttachment, type Chip } from '../lib/attach';
import { logTerminal } from '../lib/store';
import { openFolder, showDrive } from '../lib/driveShow';
import { decideRun, mostUsed, runItem, slug, usePendingRun } from '../lib/launcher';

const LEVEL_CLASS: Record<string, string> = {
  info: 'text-[var(--primary)]',
  warn: 'text-[var(--accent)]',
  alert: 'text-[var(--danger)] font-bold',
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
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; name: string; path: string[] }>).detail;
      if (d?.id) void openFolder(d.id, d.name, (d.path ?? []).slice(0, -1));
    };
    window.addEventListener('jarvis:folder:open', on);
    return () => window.removeEventListener('jarvis:folder:open', on);
  }, []);
  const wake = useWake();
  const [value, setValue] = useState('');
  useProjects();
  const pend = usePendingRun();
  const [menu, setMenu] = useState(false);
  const [view, setView] = useState<'chat' | 'log'>('chat');
  const convo = activeConversation();
  const msgs = convo?.messages ?? [];
  const [chips, setChips] = useState<Chip[]>([]);
  const seq = useRef(0);
  const addFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 5)) {
      const id = ++seq.current;
      setChips((c) => [...c, { id, name: f.name, mime: f.type, size: f.size, where: '', state: 'storing', share: false }]);
      const r = await storeAttachment(f);
      setChips((c) => c.map((x) => (x.id === id ? { ...r, id } : x)));
    }
  };
  const all = listRegistry().filter((i) => i.kind === 'skill' || i.kind === 'agent');
  const ready = all.filter((i) => i.status === 'approved' && !i.needs);
  const slash = value.startsWith('/');
  const term = slash ? value.slice(1).split(/\s/)[0].toLowerCase() : '';
  const typingName = slash && !/\s/.test(value);
  const matches = (menu && !slash ? all : typingName ? all.filter((i) => slug(i.name).includes(slug(term)) || i.name.toLowerCase().includes(term)) : []).sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved'));
  const showMenu = menu || typingName;
  const pick = (i: RegistryItem) => { if (i.status !== 'approved' || i.needs) return; setValue(`/${slug(i.name)} `); setMenu(false); document.getElementById('commandInput')?.focus(); };
  const micOn = state.micState !== 'DISCONNECTED';
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [state.terminal, msgs.length, view]);

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">01 // JARVIS CHAT</span>
        <span className="flex items-center gap-1">
          <button type="button" onClick={() => setView('chat')} className={`hud-btn px-1.5 py-0.5 text-[9px] ${view === 'chat' ? 'active' : ''}`}>CHAT</button>
          <button type="button" title="Raw system log lines (boot, tools, routes)" onClick={() => setView('log')} className={`hud-btn px-1.5 py-0.5 text-[9px] ${view === 'log' ? 'active' : ''}`}>LOG</button>
        </span>
      </div>
      {view === 'chat' ? (
        <div ref={log} aria-live="polite" className="terminal-scroll h-[190px] overflow-y-auto bg-black/45 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[11px] leading-relaxed flex flex-col gap-1.5">
          {msgs.length === 0 && <span className="text-[var(--text-dim)]">No messages yet. Ask JARVIS anything below.</span>}
          {msgs.map((m, i) => (
            <div key={`${m.at}-${i}`} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={m.role === 'user'
                ? 'max-w-[85%] rounded-lg px-2.5 py-1.5 bg-[rgba(var(--primary-rgb),0.16)] border border-[rgba(var(--primary-rgb),0.4)] text-[var(--text-main)]'
                : 'max-w-[92%] rounded-lg px-2.5 py-1.5 bg-black/60 border border-[rgba(255,255,255,0.14)] text-[var(--text-main)]'}>
                <span className="block text-[9px] tracking-widest text-[var(--text-dim)] mb-0.5">{m.role === 'user' ? 'YOU' : 'JARVIS'} . {(m.at ?? '').slice(11, 16)}</span>
                <Markdown text={m.text} />
                {m.honesty?.question && <span className="block text-[10px] tracking-wide mt-1 leading-snug"><b className="text-emerald-300">JARVIS ASKS //</b> <span className="text-[var(--text-main)]">{m.honesty.question}</span></span>}
                {m.honesty?.source && <span className="block text-[10px] tracking-wide mt-1 leading-snug"><b className="text-[var(--primary)]">SOURCE //</b> <span className="text-[var(--text-soft)]">{m.honesty.source}</span></span>}
                {(m.honesty?.flags ?? []).map((f) => (
                  <span key={f} className="block text-[10px] tracking-wide mt-1 leading-snug"><b className="text-amber-400">HONESTY CHECK //</b> <span className="text-amber-200">{f} - no tool confirmed it in this chat</span></span>
                ))}
                {m.route && <span className="block text-[10px] tracking-wide mt-1 leading-snug"><b className="text-[var(--primary)]">ROUTE //</b> <span className="text-[var(--text-soft)]">{m.route}</span></span>}
                {!!m.steps?.length && <span className="block text-[10px] tracking-wide mt-1 leading-snug"><b className="text-[var(--primary)]">STEPS //</b> <span className="text-[var(--text-soft)]">{m.steps.map((x) => `${x.name} ${x.status} ${x.ms}ms`).join(' . ')}</span></span>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div ref={log} aria-live="polite" className="terminal-scroll h-[190px] overflow-y-auto bg-black/45 p-2.5 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[11px] space-y-1 leading-relaxed">
          {state.terminal.map((e) => (
            <div key={e.id}>
              <span className="text-[var(--text-dim)]">[{e.ts}]</span> <span className={LEVEL_CLASS[e.level] ?? LEVEL_CLASS.info}>{e.text}</span>
            </div>
          ))}
        </div>
      )}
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
                const ok = i.status === 'approved' && !i.needs;
                return (
                  <button key={i.id} type="button" role="option" aria-selected={false} disabled={!ok} onClick={() => pick(i)} className={`w-full flex justify-between px-2 py-1 rounded text-left ${ok ? 'hover:bg-[rgba(var(--primary-rgb),0.15)]' : 'opacity-45'}`}>
                    <span>/{slug(i.name)} <span className="text-[var(--text-dim)]">{i.description.slice(0, 50)}</span></span>
                    <span className={ok ? 'text-[var(--text-dim)]' : 'text-[var(--accent)]'}>{ok ? 'APPROVED' : i.needs ? (i.needs === 'mcp' ? 'NEEDS MCP CLIENT' : 'NEEDS AGENT RUNNER') : 'DRAFT, approve first'}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {chips.length > 0 && (
        <div className="flex flex-col gap-1 font-mono-tech text-[10px]" aria-label="attached files">
          {chips.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1">
              <span className="text-[var(--primary)]">FILE</span>
              <span className="text-[var(--text-main)]">{c.name}</span>
              <span className="text-[var(--text-dim)]">{c.size >= 1e6 ? `${(c.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(c.size / 1000))} KB`}</span>
              {c.state === 'storing' && <span className="text-[var(--accent)]">STORING...</span>}
              {c.state === 'stored' && <span className="text-[var(--text-dim)]">saved in {c.where}</span>}
              {c.state === 'error' && <span className="text-[var(--alert)]">{c.note}</span>}
              {c.state === 'stored' && ((c.image || c.frames?.length || (isText(c.mime) && c.text)) ? (
                <label className="flex items-center gap-1"><input type="checkbox" checked={c.share} onChange={(e) => setChips((x) => x.map((y) => (y.id === c.id ? { ...y, share: e.target.checked } : y)))} />{c.frames?.length ? `SHOW VIDEO FRAMES (${c.frames.length} sampled pictures, no audio, text DLP cannot read pictures)` : c.image ? 'SHOW IMAGE TO JARVIS (goes to a vision brain, text DLP cannot read pictures)' : 'SHOW TO JARVIS (first 4000 chars, DLP checked)'}</label>
              ) : <span className="text-[var(--text-dim)]">stored only, JARVIS does not see it</span>)}
              <button type="button" className="hud-btn px-1.5 py-0.5 ml-auto" onClick={() => setChips((x) => x.filter((y) => y.id !== c.id))} title="Removes the chip only. The saved copy stays where it is.">X</button>
            </div>
          ))}
        </div>
      )}
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          const raw0 = value.trim();
          if (!raw0 && chips.every((c) => !c.share)) return;
          setValue(''); setMenu(false);
          const sharing = chips.filter((c) => c.share && c.state === 'stored');
          setPendingImages(sharing.flatMap((c) => (c.frames?.length ? c.frames : c.image ? [c.image] : [])).slice(0, 8).map((d) => ({ mime: 'image/jpeg', data: d })));
          setChips([]);
          if (sharing.length) {
            void (async () => {
              let extra = '';
              for (const c of sharing) { const r = await shareText(c); if (r.ok) extra += r.block; else logTerminal(`ATTACHMENT ${c.name} NOT SENT TO JARVIS: ${r.error ?? 'not readable text'}`, 'warn'); }
              executeCommand((raw0 || 'Please look at the attached file.') + extra);
            })();
            return;
          }
          const raw = raw0;
          const sh = raw.match(/^\/(files|ls|open|show)\s*([\s\S]*)$/i);
          if (sh) { void showDrive(sh[1].toLowerCase() === 'open' || sh[1].toLowerCase() === 'show' ? sh[2] : ''); return; }
          const m = raw.match(/^\/(\S+)\s*([\s\S]*)$/);
          if (m) {
            const it = all.find((i) => slug(i.name) === slug(m[1]));
            if (it) { void runItem(it, m[2]); return; }
          }
          executeCommand(raw);
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <div className="flex items-center flex-1 basis-full min-w-0 bg-black/50 border border-[rgba(var(--primary-rgb),0.35)] focus-within:border-[var(--primary)] rounded-lg px-3 py-1.5">
          <span className="font-mono-tech text-xs text-[var(--primary)] mr-2">JARVIS&gt;</span>
          <input id="commandInput" type="text" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ask or give a directive..." className="w-full bg-transparent border-none outline-none font-mono-tech text-xs text-[var(--text-main)] placeholder-[var(--text-dim)]" />
        </div>
        <label className="hud-btn whitespace-nowrap px-1.5 py-1.5 font-orbitron text-[10px] font-bold tracking-wider cursor-pointer" title="Attach a file (image, txt, md, json, csv, PDF). It is saved first. JARVIS only sees a text file if you tick SHOW TO JARVIS.">
          ATTACH
          <input type="file" multiple className="hidden" accept={ATTACH_ACCEPT} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        </label>
        <button type="button" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={`hud-btn whitespace-nowrap px-1.5 py-1.5 font-orbitron text-[10px] font-bold tracking-wider ${menu ? 'active' : ''}`} title="Run an approved skill or agent. You can also type /">RUN ▾</button>
        <button type="button" id="voiceLoop" aria-pressed={state.voiceLoop} onClick={() => (state.voiceLoop ? stopVoiceLoop() : void startVoiceLoop())} title="Continuous voice chat: speak, JARVIS answers aloud, then listens again. The mic stays closed while JARVIS speaks. Stop ends the link. Risky actions still need a click on CONFIRM, never a spoken yes." className={`hud-btn whitespace-nowrap px-1.5 py-1.5 font-orbitron text-[10px] font-bold tracking-wider ${state.voiceLoop ? 'active' : ''}`}>{state.voiceLoop ? 'VOICE: STOP' : 'VOICE CHAT'}</button>
        <button type="submit" className="hud-btn px-2 py-1.5 font-orbitron text-[10px] font-bold tracking-wider">EXEC</button>
      </form>
      <div className="flex flex-wrap items-center gap-1 font-mono-tech text-[9px] tracking-widest" aria-label="quick run">
        <span className="text-[var(--text-dim)]">QUICK RUN</span>
        {ready.length === 0 && <span className="text-[var(--text-dim)] tracking-normal">no approved skills or agents yet (add them in AGENTS &amp; SKILLS)</span>}
        {mostUsed(ready).map((i) => (
          <button key={i.id} type="button" onClick={() => setValue(`/${slug(i.name)} `)} className="hud-btn px-1.5 py-0.5 text-[9px] tracking-normal" title={i.description}>/{slug(i.name)} <span className="text-[var(--text-dim)]">{i.kind === 'agent' ? 'AGENT' : 'SKILL'}</span></button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] tracking-widest">
        <a href="#settings" className="hud-btn px-2 py-1" title="Wake word is switched on in SETTINGS">WAKE WORD: {wake.status === 'listening' ? 'LISTENING' : wakeSupported() ? 'OFF (SETTINGS)' : 'NOT SUPPORTED'}</a>
      </div>
    </div>
  );
}
