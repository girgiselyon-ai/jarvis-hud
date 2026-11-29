import { useState } from 'react';
import {
  renameConversation,
  activeConversation,
  deleteConversation,
  listConversations,
  newConversation,
  switchConversation,
  useProjects,
} from '../lib/projects';

export function ConversationsPanel() {
  useProjects();
  const convos = listConversations();
  const active = activeConversation();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">06 // CONVERSATIONS</span>
        <button
          type="button"
          onClick={() => newConversation()}
          className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)] border border-[rgba(var(--primary-rgb),0.4)] rounded-lg px-2.5 py-1"
        >
          NEW
        </button>
      </div>
      {convos.length === 0 ? (
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)] leading-relaxed">
          Nothing yet. Every exchange with JARVIS is saved here and he remembers the thread.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto font-mono-tech text-xs">
          {convos.map((convo) => (
            <div
              key={convo.id}
              className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border ${
                convo.id === active?.id
                  ? 'border-[rgba(var(--primary-rgb),0.5)] bg-[rgba(var(--primary-rgb),0.08)]'
                  : 'border-[rgba(var(--primary-rgb),0.15)] bg-black/30'
              }`}
            >
              {renaming === convo.id ? (
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { renameConversation(convo.id, draft); setRenaming(null); }
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  onBlur={() => setRenaming(null)}
                  className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.4)] rounded px-1.5 py-0.5 text-xs text-[var(--text-main)] outline-none"
                />
              ) : (
                <button type="button" className="flex-1 text-left truncate" onClick={() => switchConversation(convo.id)}>
                  <span className="text-[var(--text-main)]">{convo.title}</span>
                  <span className="text-[10px] text-[var(--text-dim)]"> . {convo.messages.length}</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Rename conversation"
                className="text-[10px] text-[var(--text-dim)] hover:text-[var(--primary)] px-1"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setRenaming(convo.id); setDraft(convo.title); }}
              >
                edit
              </button>
              <button
                type="button"
                aria-label="Delete conversation"
                className="text-[10px] text-[var(--text-dim)] hover:text-[var(--alert)] px-1"
                onClick={() => deleteConversation(convo.id)}
              >
                x
              </button>
            </div>
          ))}
        </div>
      )}
      {active && active.messages.length > 0 && (
        <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto font-mono-tech text-[11px] leading-snug border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
          {active.messages.slice(-12).map((m, i) => (
            <p key={`${m.at}-${i}`} className={m.role === 'user' ? 'text-[var(--text-main)]' : 'text-[var(--primary)]'}>
              <span className="text-[var(--text-dim)]">{m.role === 'user' ? 'YOU' : 'JARVIS'} </span>
              {m.text}
              {m.route && <span className="block text-[9px] tracking-wider text-[var(--text-dim)]">ROUTE // {m.route}</span>}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
