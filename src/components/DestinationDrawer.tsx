import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { findDest, orderedNodes, orderedTabs, searchDestinations, trailOf, type DestNode } from '../lib/destinations';
import { noteDestOpen, useDestUsage } from '../lib/destUsage';
import { openBarSection, openSubTab } from './TabFrame';
import { SectionView } from './SectionView';
import { ScrollBody } from './ScrollBody';

/**
 * Every place in the app, in one drawer, in the shape he already knows.
 *
 * Level one is the old header tabs, level two the old sub-tabs, and then whatever sits inside them,
 * as deep as the tree goes. The drawer shows one level of children at a time, with a breadcrumb back
 * up, so depth never turns into a wall; the search at the top is scoped to where you are, and the
 * global search flattens every level so a deep item is one jump away.
 */
export function DestinationDrawer() {
  const usage = useDestUsage();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const [scope, setScope] = useState<string | null>(null);
  const [win, setWin] = useState<DestNode | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const tabs = useMemo(() => orderedTabs(usage), [usage]);
  const scopeNode = scope ? findDest(scope) : null;
  const trail = scope ? trailOf(scope) : [];
  const rows = useMemo(() => {
    if (scopeNode) return orderedNodes(scopeNode.children ?? [], usage);
    return tabs.flatMap((t) => t.items);
  }, [scopeNode, tabs, usage]);
  const hits = useMemo(() => {
    const all = searchDestinations(q, usage, 40);
    if (!scope) return all.slice(0, 12);
    return all.filter((h) => h.node.id.startsWith(`${scope}/`)).slice(0, 12);
  }, [q, usage, scope]);
  const list = q.trim() ? hits.map((h) => h.node) : rows;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (win) setWin(null);
        else if (scope) setScope(null);
        else setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [win, scope]);
  useEffect(() => {
    if (open) window.setTimeout(() => input.current?.focus(), 0);
  }, [open, scope]);

  const openDest = (d: DestNode) => {
    noteDestOpen(d.id);
    if (d.sub) openSubTab(d.sub.name, d.sub.id);
    if (d.bar) openBarSection(d.bar.name, d.bar.id);
    setWin(d);
    setOpen(false);
    setQ('');
    setI(0);
  };

  const row = (d: DestNode, depth: number) => (
    <div key={d.id} className="dest-row" style={{ paddingLeft: (depth - 1) * 12 }}>
      <button type="button" role="option" aria-selected={false} className="dest-item" onClick={() => openDest(d)}>
        <span className="dest-item-label">{d.label}</span>
        <span className="dest-item-hint">{d.hint}</span>
      </button>
      {d.children?.length ? (
        <button type="button" className="dest-more" aria-label={`Open everything inside ${d.label}`} onClick={() => { setScope(d.id); setQ(''); setI(0); }}>
          {d.children.length} ›
        </button>
      ) : null}
    </div>
  );

  return createPortal(
    <>
      <button type="button" className="dest-btn" aria-label="Open every place in JARVIS" aria-expanded={open} onClick={() => { setOpen((v) => !v); setQ(''); setI(0); setScope(null); }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        <span>ALL</span>
      </button>

      {open && (
        <div className="dest-drawer" role="dialog" aria-label="Every place in JARVIS">
          <nav className="dest-crumb" aria-label="Where you are">
            <button type="button" className="dest-crumb-link" onClick={() => { setScope(null); setQ(''); }}>ALL</button>
            {trail.map((t) => (
              <span key={t.id} className="dest-crumb-part">
                <span aria-hidden="true">/</span>
                <button type="button" className="dest-crumb-link" onClick={() => { setScope(t.id); setQ(''); }}>{t.label}</button>
              </span>
            ))}
          </nav>
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, Math.max(list.length - 1, 0))); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); const d = list[i]; if (d) openDest(d); }
            }}
            className="dest-search"
            placeholder={scopeNode ? `Search inside ${scopeNode.label}...` : 'Search every place: files, memory, keys...'}
            aria-label="Search every place"
          />
          <div className="dest-list" role="listbox">
            {q.trim() && hits.length === 0 && <p className="dest-empty">Nothing matches here. Clear the search to see everything.</p>}
            {!q.trim() && !scopeNode && tabs.map((t) => (
              <div key={t.id} className="dest-group">
                <span className="dest-group-label">{t.label}</span>
                {t.items.map((item) => row(item, 2))}
              </div>
            ))}
            {!q.trim() && scopeNode && (
              <div className="dest-group">
                <span className="dest-group-label">{scopeNode.label}</span>
                {(scopeNode.children ?? []).length === 0 && <p className="dest-empty">Nothing sits inside this one: opening it shows the panel itself.</p>}
                {rows.map((d) => row(d, 3))}
              </div>
            )}
            {q.trim() && hits.map((h, k) => (
              <button key={h.node.id} type="button" role="option" aria-selected={k === i} onMouseEnter={() => setI(k)} onClick={() => openDest(h.node)}
                className={`dest-item ${k === i ? 'active' : ''}`}>
                <span className="dest-item-label">{h.node.label}</span>
                <span className="dest-item-hint">{h.path}</span>
              </button>
            ))}
          </div>
          <p className="dest-foot">Esc goes up one level, then closes.</p>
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
            <ScrollBody className="dest-win-body" label={`${win.label} panel`}>
              <SectionView view={win.view} />
            </ScrollBody>
          </section>
        </div>
      )}
    </>,
    document.body,
  );
}
