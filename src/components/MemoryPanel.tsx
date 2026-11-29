import { useState } from 'react';
import {
  MEMORY_CATEGORIES,
  deleteFactById,
  editFact,
  getCaptureMode,
  listAllFacts,
  rememberFact,
  searchMemory,
  setCaptureMode,
  useProjects,
  type CaptureMode,
  type MemoryCategory,
} from '../lib/projects';

const MODES: Array<{ id: CaptureMode; label: string; hint: string }> = [
  { id: 'approval_required', label: 'ASK ME', hint: 'JARVIS proposes, you approve' },
  { id: 'automatic', label: 'AUTO', hint: 'JARVIS saves directly, undoable' },
  { id: 'manual_only', label: 'MANUAL', hint: 'only you write memory' },
];

const catLabel = (id?: MemoryCategory): string => MEMORY_CATEGORIES.find((c) => c.id === id)?.label ?? 'Unsorted';

export function MemoryPanel() {
  const { active } = useProjects();
  const mode = getCaptureMode();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MemoryCategory | 'all'>('all');
  const [text, setText] = useState('');
  const [cat, setCat] = useState<MemoryCategory>('preferences');
  const [imp, setImp] = useState(3);
  const [tags, setTags] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const all = listAllFacts();
  const found = query.trim() ? new Set(searchMemory(query, 50).map((r) => r.id)) : null;
  const rows = all
    .filter(({ fact }) => (filter === 'all' || fact.category === filter) && (!found || found.has(fact.id)))
    .sort((a, b) => (b.fact.importance ?? 3) - (a.fact.importance ?? 3) || b.fact.at.localeCompare(a.fact.at));

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">07 // MEMORY</span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">{all.length} ENTRIES</span>
      </div>

      <div className="flex flex-col gap-1 font-mono-tech text-[10px] tracking-widest">
        <span className="text-[var(--text-dim)]">CAPTURE MODE</span>
        <div className="flex gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              title={m.hint}
              onClick={() => setCaptureMode(m.id)}
              className={`flex-1 rounded-lg border py-1 ${mode === m.id ? 'border-[rgba(var(--primary-rgb),0.7)] text-[var(--primary)] bg-[rgba(var(--primary-rgb),0.1)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className="text-[var(--text-dim)] normal-case tracking-normal">{MODES.find((m) => m.id === mode)?.hint}</span>
      </div>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="search memory"
        className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none"
      />
      <div className="flex flex-wrap gap-1 font-mono-tech text-[10px] tracking-wider">
        {[{ id: 'all' as const, label: 'All' }, ...MEMORY_CATEGORIES].map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setFilter(c.id)}
            className={`px-2 py-0.5 rounded-full border ${filter === c.id ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'}`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto font-mono-tech text-xs">
        {rows.length === 0 ? (
          <span className="text-[11px] text-[var(--text-dim)]">{all.length === 0 ? 'Memory is empty. Add the first entry below or ask JARVIS to remember something.' : 'No entries match.'}</span>
        ) : (
          rows.map(({ project, fact }) => (
            <div key={fact.id} className="rounded-lg border border-[rgba(var(--primary-rgb),0.15)] bg-black/30 px-2.5 py-1.5 flex flex-col gap-1">
              {editing === fact.id ? (
                <div className="flex flex-col gap-1">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={2}
                    className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded px-2 py-1 text-xs text-[var(--text-main)] outline-none"
                  />
                  <div className="flex gap-3 text-[10px] tracking-widest">
                    <button type="button" className="text-[var(--primary)]" onClick={() => { editFact(fact.id, { text: draft }); setEditing(null); }}>SAVE</button>
                    <button type="button" className="text-[var(--text-dim)]" onClick={() => setEditing(null)}>CANCEL</button>
                  </div>
                </div>
              ) : (
                <span className="text-[var(--text-main)] leading-snug">{fact.text}</span>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-dim)]">
                <span>{project.name}</span>
                <select
                  value={fact.category ?? ''}
                  onChange={(e) => editFact(fact.id, { category: e.target.value as MemoryCategory })}
                  className="bg-transparent text-[var(--primary)] outline-none"
                >
                  <option value="" disabled className="bg-black">{catLabel(undefined)}</option>
                  {MEMORY_CATEGORIES.map((c) => <option key={c.id} value={c.id} className="bg-black">{c.label}</option>)}
                </select>
                <button type="button" title="importance" className="text-[var(--alert)]" onClick={() => editFact(fact.id, { importance: ((fact.importance ?? 3) % 5) + 1 })}>
                  {'*'.repeat(fact.importance ?? 3)}
                </button>
                {(fact.tags ?? []).map((t) => <span key={t}>#{t}</span>)}
                <span className="ml-auto flex gap-3 tracking-widest">
                  <button type="button" onClick={() => { setEditing(fact.id); setDraft(fact.text); }}>EDIT</button>
                  <button type="button" className="hover:text-[var(--alert)]" onClick={() => deleteFactById(fact.id)}>DEL</button>
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        className="flex flex-col gap-1.5 font-mono-tech text-xs"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || !active) return;
          rememberFact(text, undefined, { category: cat, importance: imp, tags: tags.split(',') });
          setText('');
          setTags('');
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={active ? `add to ${active.name}` : 'create a project first'}
          disabled={!active}
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-main)] outline-none"
        />
        <div className="flex gap-1.5">
          <select value={cat} onChange={(e) => setCat(e.target.value as MemoryCategory)} className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-1.5 py-1 text-[11px] text-[var(--text-main)] outline-none">
            {MEMORY_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select value={imp} onChange={(e) => setImp(Number(e.target.value))} className="w-14 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-1.5 py-1 text-[11px] text-[var(--text-main)] outline-none">
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="tags, comma" className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 text-[11px] text-[var(--text-main)] outline-none" />
          <button type="submit" disabled={!active} className="px-3 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] text-[10px] tracking-widest text-[var(--primary)]">ADD</button>
        </div>
      </form>
    </div>
  );
}
