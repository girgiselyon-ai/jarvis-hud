import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { hashOf, projectHits } from '../lib/navTools';
import { searchDestinations } from '../lib/destinations';
import { useDestUsage } from '../lib/destUsage';
import { listProjects, switchProject } from '../lib/projects';

/** Ctrl+K (or the GO button): type a tab or setting name, Enter jumps there. Only moves you; it never runs anything. */
export function QuickNav() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const usage = useDestUsage();
  const nav = searchDestinations(q, usage).map((h) => ({ key: h.node.id, dest: h.node.route.split('/')[0] as never, section: h.node.route.split('/')[1] ?? '', label: h.node.label, path: `${h.path} / ${h.node.label}`, hint: h.node.hint }));
  const projs = projectHits(q, listProjects());
  const hits = [...projs.map((p) => ({ key: `project:${p.id}`, path: `OPEN PROJECT / ${p.name}`, projectId: p.id as string | undefined, dest: 'chat' as const, section: '' })), ...nav.map((h) => ({ ...h, projectId: undefined as string | undefined }))];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((v) => !v); setQ(''); setI(0); }
      else if (e.key === 'Escape') setOpen(false);
    };
    const onOpen = () => { setOpen(true); setQ(''); setI(0); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('jarvis:quicknav', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('jarvis:quicknav', onOpen); };
  }, []);
  useEffect(() => { if (open) window.setTimeout(() => ref.current?.focus(), 0); }, [open]);
  const go = (n: number) => { const h = hits[n]; if (!h) return; if (h.projectId) { switchProject(h.projectId, true); window.location.hash = 'chat'; } else window.location.hash = hashOf(h); setOpen(false); };
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]" role="dialog" aria-label="Go to">
      <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
      <div className="relative w-[min(520px,94vw)] hud-panel corner-brackets p-3 flex flex-col gap-2 bg-[#05070d]">
        <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Go to a tab or setting: runs, google, keys, files..."
          aria-label="Go to"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, Math.max(hits.length - 1, 0))); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); go(i); }
          }}
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-3 py-2 font-mono-tech text-[12px] text-[var(--text-main)] outline-none" />
        <div className="flex flex-col gap-1" role="listbox">
          {q.trim() && hits.length === 0 && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing matches. Try a shorter word.</span>}
          {hits.map((h, n) => (
            <button key={h.key} type="button" role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => go(n)}
              className={`hud-btn text-left px-2.5 py-1.5 font-orbitron text-[10px] tracking-widest ${n === i ? 'active' : ''}`}>{h.path}</button>
          ))}
          {!q.trim() && <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Ctrl+K opens this anywhere. Enter goes, Esc closes.</span>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
