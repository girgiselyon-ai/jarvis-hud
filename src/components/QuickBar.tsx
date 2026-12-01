import { useEffect, useState } from 'react';
import { findTarget, hashOf, pushRecent, quickLinks, togglePin } from '../lib/navTools';

const read = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

/** Pinned and recently used tabs, one tap away. Saved per browser. A star on the current tab pins it. */
export function QuickBar({ cur }: { cur: string }) {
  const [pins, setPins] = useState(() => read('jarvis.nav.pins'));
  const [recent, setRecent] = useState(() => read('jarvis.nav.recent'));
  useEffect(() => {
    if (!findTarget(cur) || cur === 'home') return;
    setRecent((r) => { const n = pushRecent(r, cur); write('jarvis.nav.recent', n); return n; });
  }, [cur]);
  const links = quickLinks(pins, recent);
  const pinned = pins.includes(cur);
  const here = findTarget(cur);
  return (
    <div className="relative z-10 flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]" aria-label="Pinned and recent tabs">
      <button type="button" className="hud-btn px-2.5 py-1 font-orbitron text-[10px]" title="Go to any tab or setting (Ctrl+K)" onClick={() => window.dispatchEvent(new Event('jarvis:quicknav'))}>GO TO... CTRL+K</button>
      {links.map((l) => (
        <a key={l.key} href={`#${hashOf(l)}`} className={`hud-btn px-2 py-1 ${l.key === cur ? 'active' : ''}`}>{pins.includes(l.key) ? '* ' : ''}{l.label}</a>
      ))}
      {here && cur !== 'home' && (
        <button type="button" className="hud-btn px-2 py-1" aria-pressed={pinned} title={pinned ? 'Unpin this tab' : 'Pin this tab to the bar'}
          onClick={() => setPins((p) => { const n = togglePin(p, cur); write('jarvis.nav.pins', n); return n; })}>{pinned ? 'UNPIN THIS' : 'PIN THIS'}</button>
      )}
    </div>
  );
}
