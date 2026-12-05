import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { orderedGroups, searchDestinations, type DestNode } from '../lib/destinations';
import { noteDestOpen, useDestUsage } from '../lib/destUsage';
import { openSubTab } from './TabFrame';
import { SectionView } from './SectionView';

/**
 * Every place in the app, in one drawer.
 *
 * Search is the first thing in it and matches the words people type. Below it, the registry's own
 * order: five groups, three levels, each destination opening its real panel over the cosmos.
 * Nothing is listed twice and nothing here knows a particular person's habits: the order starts
 * neutral and adapts from this device's use.
 */
export function DestinationDrawer() {
  const usage = useDestUsage();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const [win, setWin] = useState<DestNode | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => orderedGroups(usage), [usage]);
  const hits = useMemo(() => searchDestinations(q, usage), [q, usage]);
  const flat = useMemo(() => (q.trim() ? hits : groups.flatMap((g) => g.items.flatMap((x) => [x, ...(x.children ?? [])]))), [q, hits, groups]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWin(null);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) window.setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  const openDest = (d: DestNode) => {
    noteDestOpen(d.id);
    if (d.sub) openSubTab(d.sub.name, d.sub.id);
    setWin(d);
    setOpen(false);
    setQ('');
    setI(0);
  };

  return createPortal(
    <>
      <button type="button" className="dest-btn" aria-label="Open every place in JARVIS (Ctrl+K)" aria-expanded={open} onClick={() => { setOpen((v) => !v); setQ(''); setI(0); }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        <span>ALL</span>
      </button>

      {open && (
        <div className="dest-drawer" role="dialog" aria-label="Every place in JARVIS">
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, Math.max(flat.length - 1, 0))); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); const d = flat[i]; if (d) openDest(d); }
            }}
            className="dest-search"
            placeholder="Search: files, memory, keys, devices..."
            aria-label="Search every place"
          />
          <div className="dest-list" role="listbox">
            {q.trim() && hits.length === 0 && <p className="dest-empty">Nothing matches that. Try one word.</p>}
            {!q.trim() && groups.map((g) => (
              <div key={g.id} className="dest-group">
                <span className="dest-group-label">{g.label}</span>
                {g.items.map((item) => (
                  <div key={item.id}>
                    <button type="button" role="option" aria-selected={false} className="dest-item" onClick={() => openDest(item)}>
                      <span className="dest-item-label">{item.label}</span>
                      <span className="dest-item-hint">{item.hint}</span>
                    </button>
                    {item.children?.length ? (
                      <div className="dest-children">
                        {item.children.map((c) => (
                          <button key={c.id} type="button" className="dest-child" onClick={() => openDest(c)}>{c.label}</button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ))}
            {q.trim() && hits.map((h, n) => (
              <button key={h.id} type="button" role="option" aria-selected={n === i} onMouseEnter={() => setI(n)} onClick={() => openDest(h)}
                className={`dest-item ${n === i ? 'active' : ''}`}>
                <span className="dest-item-label">{h.label}</span>
                <span className="dest-item-hint">{h.hint}</span>
              </button>
            ))}
          </div>
          <p className="dest-foot">Ctrl+K opens this anywhere. Esc closes.</p>
        </div>
      )}

      {win && (
        <div className="dest-win-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setWin(null); }}>
          <section className="dest-win" role="dialog" aria-label={win.label}>
            <header className="dest-win-bar">
              <div className="dest-win-title">
                <span className="dest-win-name">{win.label}</span>
                <span className="dest-win-hint">{win.hint}</span>
              </div>
              <button type="button" className="hud-btn px-2 py-0.5 font-mono-tech text-[10px] tracking-widest" onClick={() => setWin(null)}>CLOSE</button>
            </header>
            <div className="dest-win-body">
              <SectionView view={win.view} />
            </div>
          </section>
        </div>
      )}
    </>,
    document.body,
  );
}
