import { useEffect, useRef, useState } from 'react';
import { Markdown } from './Markdown';
import {
  renameConversation,
  activeConversation,
  deleteConversation,
  listConversations,
  newConversation,
  listProjects,
  getActiveProject,
  switchConversation,
  useProjects,
} from '../lib/projects';

const when = (iso?: string) => (iso ? iso.slice(5, 16).replace('T', ' ') : '');

// Master-detail: the list on the left, the whole transcript on the right.
export function ConversationsPanel() {
  useProjects();
  const all = listConversations();
  const proj = getActiveProject();
  const [scope, setScope] = useState<'project' | 'general' | 'all'>('project');
  const nameOf = (id?: string | null) => (typeof id === 'string' ? (listProjects().find((p) => p.id === id)?.name ?? 'deleted project') : 'General');
  const eff = scope === 'project' && !proj ? 'all' : scope;
  const convos = eff === 'all' ? all : eff === 'general' ? all.filter((c) => !c.projectId) : all.filter((c) => c.projectId === proj?.id);
  const active = activeConversation();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [sure, setSure] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [active?.id, active?.messages.length]);
  const s = q.trim().toLowerCase();
  const shown = s ? convos.filter((c) => c.title.toLowerCase().includes(s) || c.messages.some((m) => m.text.toLowerCase().includes(s))) : convos;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-3">
      <div className="hud-panel corner-brackets p-3 flex flex-col gap-2 lg:max-h-[70vh]">
        <div className="flex items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search titles and messages" aria-label="search conversations"
            className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none" />
          <button type="button" onClick={() => newConversation(eff === 'general' ? null : undefined)} className="hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest" title={eff === 'general' ? 'New general chat (no project)' : proj ? `New chat in ${proj.name}` : 'New chat'}>+ NEW</button>
          <button type="button" onClick={() => { newConversation(null); setScope('general'); }} className="hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest" title="A chat that belongs to no project. Its memory goes to Core.">+ GENERAL</button>
        </div>
        <div className="flex gap-1.5 flex-wrap font-mono-tech text-[10px]">
          {([['project', proj ? proj.name.slice(0, 18).toUpperCase() : 'PROJECT'], ['general', 'GENERAL'], ['all', 'ALL']] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setScope(k)} className={`hud-btn px-2 py-0.5 tracking-widest ${eff === k ? 'active' : ''}`}>{label}</button>
          ))}
        </div>
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">{shown.length} of {convos.length} conversation(s){eff === 'project' && proj ? ` in ${proj.name}` : ''}</div>
        {convos.length === 0 ? (
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)] leading-relaxed">Empty. Talk to JARVIS in HOME and each thread is saved here, or press + NEW.</p>
        ) : (
          <div className="flex flex-col gap-1.5 overflow-y-auto font-mono-tech text-xs">
            {shown.length === 0 && <span className="text-[var(--text-dim)]">No conversation matches.</span>}
            {shown.map((convo) => {
              const last = convo.messages[convo.messages.length - 1];
              const on = convo.id === active?.id;
              return (
                <div key={convo.id} className={`rounded-lg border px-2.5 py-1.5 flex flex-col gap-0.5 ${on ? 'border-[rgba(var(--primary-rgb),0.6)] bg-[rgba(var(--primary-rgb),0.1)]' : 'border-[rgba(var(--primary-rgb),0.15)] bg-black/30'}`}>
                  {renaming === convo.id ? (
                    <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { renameConversation(convo.id, draft); setRenaming(null); } if (e.key === 'Escape') setRenaming(null); }}
                      onBlur={() => setRenaming(null)}
                      className="min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.4)] rounded px-1.5 py-0.5 text-xs text-[var(--text-main)] outline-none" />
                  ) : (
                    <button type="button" className="text-left" onClick={() => switchConversation(convo.id)}>
                      <span className="block truncate text-[var(--text-main)]">{convo.title}{eff === 'all' ? <span className="text-[9px] text-[var(--primary)]"> . {nameOf(convo.projectId).slice(0, 16)}</span> : null}</span>
                      <span className="block truncate text-[10px] text-[var(--text-dim)]">{convo.messages.length} msg . {when(last?.at)} {last ? `. ${last.text.slice(0, 40)}` : ''}</span>
                    </button>
                  )}
                  <div className="flex gap-3 text-[10px]">
                    <button type="button" className="text-[var(--text-dim)] hover:text-[var(--primary)]" onMouseDown={(e) => e.preventDefault()} onClick={() => { setRenaming(convo.id); setDraft(convo.title); }}>RENAME</button>
                    <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => { if (sure === convo.id) { setSure(''); deleteConversation(convo.id); } else setSure(convo.id); }}>{sure === convo.id ? 'SURE? DELETE' : 'DELETE'}</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="hud-panel corner-brackets p-3.5 flex flex-col gap-2 min-h-[260px] lg:max-h-[70vh]">
        <div className="panel-header pb-2 font-orbitron text-xs font-bold tracking-widest text-[var(--primary)] truncate">{active ? active.title : 'NO CONVERSATION OPEN'}</div>
        {!active || active.messages.length === 0 ? (
          <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">{active ? 'This conversation is empty. Write to JARVIS in HOME and it appears here.' : 'Pick a conversation on the left.'}</p>
        ) : (
          <div className="flex flex-col gap-2 overflow-y-auto font-mono-tech text-[12px] leading-snug">
            {active.messages.map((m, i) => (
              <div key={`${m.at}-${i}`} className={`max-w-[92%] rounded-lg border px-2.5 py-1.5 ${m.role === 'user' ? 'self-end border-[rgba(var(--primary-rgb),0.2)] bg-black/30 text-[var(--text-main)]' : 'self-start border-[rgba(var(--primary-rgb),0.5)] bg-[rgba(var(--primary-rgb),0.07)] text-[var(--primary)]'}`}>
                <span className="block text-[9px] tracking-widest text-[var(--text-dim)]">{m.role === 'user' ? 'YOU' : 'JARVIS'} . {when(m.at)}</span>
                <Markdown text={m.text} />
                {m.honesty?.question && <span className="block text-[10px] tracking-wide mt-0.5 leading-snug"><b className="text-emerald-300">JARVIS ASKS //</b> <span className="text-[var(--text-main)]">{m.honesty.question}</span></span>}
                {m.honesty?.source && <span className="block text-[10px] tracking-wide mt-0.5 leading-snug"><b className="text-[var(--primary)]">SOURCE //</b> <span className="text-[var(--text-soft)]">{m.honesty.source}</span></span>}
                {(m.honesty?.flags ?? []).map((f) => (
                  <span key={f} className="block text-[10px] tracking-wide mt-0.5 leading-snug"><b className="text-amber-400">HONESTY CHECK //</b> <span className="text-amber-200">{f} - no tool confirmed it in this chat</span></span>
                ))}
                {m.route && <span className="block text-[10px] tracking-wide mt-0.5 leading-snug"><b className="text-[var(--primary)]">ROUTE //</b> <span className="text-[var(--text-soft)]">{m.route}</span></span>}
                {!!m.steps?.length && <span className="block text-[10px] tracking-wide mt-0.5 leading-snug"><b className="text-[var(--primary)]">STEPS //</b> <span className="text-[var(--text-soft)]">{m.steps.map((x) => `${x.name} ${x.status} ${x.ms}ms`).join(' . ')}</span></span>}
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>
    </div>
  );
}
