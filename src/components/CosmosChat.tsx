import { useEffect, useRef, useState } from 'react';
import { executeCommand, startVoiceLoop, stopVoiceLoop } from '../lib/jarvis';
import { useHud } from '../lib/store';
import { activeConversation, listRegistry } from '../lib/projects';
import { ATTACH_ACCEPT, storeAttachment, type Chip } from '../lib/attach';
import { showDrive } from '../lib/driveShow';
import { decideRun, runItem, slug, usePendingRun } from '../lib/launcher';
import { Markdown } from './Markdown';

/**
 * The chat as a large surface over the cosmos. It is the same conversation and the same send path
 * as the dock (executeCommand, /skill runs, /open on Drive, the pending-run approval), given a
 * readable measure: 15px body, 76ch, one block per turn, and designed empty and error states.
 */
export function CosmosChat({ onClose }: { onClose: () => void }) {
  const state = useHud();
  const convo = activeConversation();
  const msgs = convo?.messages ?? [];
  const pend = usePendingRun();
  const [value, setValue] = useState('');
  const [chips, setChips] = useState<Chip[]>([]);
  const [err, setErr] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [msgs.length]);

  const addFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? []).slice(0, 5)) {
      const id = ++seq.current;
      setChips((c) => [...c, { id, name: f.name, mime: f.type, size: f.size, where: '', state: 'storing', share: false }]);
      const r = await storeAttachment(f);
      setChips((c) => c.map((x) => (x.id === id ? { ...r, id } : x)));
    }
  };

  const send = (raw0: string) => {
    const raw = raw0.trim();
    if (!raw) return;
    setErr('');
    const all = listRegistry().filter((i) => i.kind === 'skill' || i.kind === 'agent');
    const sh = raw.match(/^\/(files|ls|open|show)\s*([\s\S]*)$/i);
    if (sh) { void showDrive(sh[1].toLowerCase() === 'open' || sh[1].toLowerCase() === 'show' ? sh[2] : ''); setValue(''); return; }
    const m = raw.match(/^\/(\S+)\s*([\s\S]*)$/);
    if (m) {
      const it = all.find((i) => slug(i.name) === slug(m[1]));
      if (it) { void runItem(it, m[2]); setValue(''); return; }
    }
    try {
      executeCommand(raw);
      setValue('');
    } catch {
      setErr('the message was not sent; nothing left this browser');
    }
  };

  return (
    <>
      <div className="cv-scrim" onClick={onClose} />
      <div className="cv-window" style={{ height: 'min(88%, 800px)' }}>
        <div className="cv-win" style={{ height: '100%' }}>
          <div className="cv-win-head">
            <span className="cv-win-title">Chat</span>
            <span className="cv-win-sub">ask, direct, or hand over a task</span>
            <span className="cv-spacer" />
            <button type="button" className="cv-btn" onClick={onClose}>Close</button>
          </div>
          <div className="cv-chat">
            <div className="cv-chat-log" ref={log} aria-live="polite">
              {msgs.length === 0 && (
                <div className="cv-empty">
                  <div className="cv-card-title">Nothing said yet</div>
                  <div>Ask a question, give a directive, or type <b>/</b> to run an approved skill.</div>
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={`${m.at}-${i}`} className={`cv-msg ${m.role === 'user' ? 'cv-msg-user' : 'cv-msg-ai'}`}>
                  <div className="cv-msg-who">{m.role === 'user' ? 'You' : 'JARVIS'}{m.at ? ` · ${String(m.at).slice(11, 16)}` : ''}</div>
                  <Markdown text={m.text} />
                  {m.honesty?.question && <div className="cv-meta"><b>JARVIS asks</b> {m.honesty.question}</div>}
                  {m.honesty?.source && <div className="cv-meta"><b>Source</b> {m.honesty.source}</div>}
                  {(m.honesty?.flags ?? []).map((f) => <div key={f} className="cv-meta cv-meta-warn"><b>Not confirmed</b> {f}</div>)}
                  {m.route && <div className="cv-meta"><b>Route</b> {m.route}</div>}
                  {!!m.steps?.length && <div className="cv-meta"><b>Steps</b> {m.steps.map((x) => `${x.name} ${x.status} ${x.ms}ms`).join(' · ')}</div>}
                </div>
              ))}
            </div>
            {pend && (
              <div className="cv-pending" role="alertdialog" aria-label="agent approval">
                <div className="cv-card-title">Run “{pend.item.name}”?</div>
                <div className="cv-card-sub">It will send exactly this text to {pend.provider} {pend.model ?? ''} (est ${pend.estUsd ?? '?'}):</div>
                <div className="cv-pending-text">{pend.text.slice(0, 400)}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button type="button" className="cv-btn cv-btn-primary" onClick={() => { decideRun(true); }}>Approve and run</button>
                  <button type="button" className="cv-btn" onClick={() => decideRun(false)}>Cancel</button>
                </div>
              </div>
            )}
            {err && <div className="cv-error" style={{ padding: '0 16px 8px' }}>{err}</div>}
            <form className="cv-composer" onSubmit={(e) => { e.preventDefault(); send(value); }}>
              <label className="cv-btn" title="Attach a file. It is saved first; JARVIS sees a text file only if you tick SHOW TO JARVIS.">
                Attach
                <input type="file" multiple accept={ATTACH_ACCEPT} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} style={{ display: 'none' }} />
              </label>
              <input className="cv-input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Ask or give a directive…" aria-label="Message JARVIS" autoComplete="off" />
              <button type="button" className="cv-btn" aria-pressed={state.voiceLoop} onClick={() => (state.voiceLoop ? stopVoiceLoop() : void startVoiceLoop())}>{state.voiceLoop ? 'Stop voice' : 'Voice'}</button>
              <button type="submit" className="cv-btn cv-btn-primary">Send</button>
            </form>
            {chips.length > 0 && <div className="cv-chips">{chips.map((c) => <span key={c.id} className="cv-chip">{c.name} · {c.state}</span>)}</div>}
          </div>
        </div>
      </div>
    </>
  );
}
