import { useState, type ReactNode } from 'react';
import { TAB_HELP } from '../lib/help';

const seenKey = (id: string) => `jarvis.help.seen.${id}`;
const wasSeen = (id: string) => { try { return localStorage.getItem(seenKey(id)) === '1'; } catch { return true; } };
const markSeen = (id: string) => { try { localStorage.setItem(seenKey(id), '1'); } catch { /* storage blocked */ } };

// Common frame for every tab after HOME: title, one line of purpose, and a
// HOW TO USE block that is open on the first visit and closed afterwards.
export function TabFrame({ id, children }: { id: string; children: ReactNode }) {
  const h = TAB_HELP[id];
  const [open, setOpen] = useState(() => !wasSeen(id));
  if (!h) return <>{children}</>;
  const toggle = () => { if (open) markSeen(id); setOpen(!open); };
  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel px-3.5 py-2.5 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col">
            <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">{h.title}</span>
            <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">{h.what}</span>
          </div>
          <button type="button" className="hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest" aria-expanded={open} onClick={toggle}>
            {open ? 'GOT IT' : '? HOW TO USE'}
          </button>
        </div>
        {open && (
          <div className="border-t border-[rgba(var(--primary-rgb),0.2)] pt-2 flex flex-col gap-1">
            <ol className="list-decimal pl-5 flex flex-col gap-0.5">
              {h.steps.map((s, i) => <li key={i} className="font-mono-tech text-[11px] text-[var(--text-main)]">{s}</li>)}
            </ol>
            {h.note && <p className="font-mono-tech text-[11px] text-[var(--alert)]">{h.note}</p>}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** Land a destination on a specific inner tab: the drawer sets this before the panel mounts. */
export function openSubTab(name: string, id: string): void {
  try { sessionStorage.setItem(`jarvis.sub.${name}`, id); } catch { /* storage blocked: the first tab opens */ }
}

export interface SubItem { id: string; label: string; hint: string; node: ReactNode }

// Inner tabs for a tab that used to stack several long panels in one scroll.
export function SubTabs({ name, items }: { name: string; items: SubItem[] }) {
  const key = `jarvis.sub.${name}`;
  const [cur, setCur] = useState(() => { try { return sessionStorage.getItem(key) || items[0].id; } catch { return items[0].id; } });
  const active = items.find((i) => i.id === cur) ?? items[0];
  const pick = (id: string) => { setCur(id); try { sessionStorage.setItem(key, id); } catch { /* ignore */ } };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={`${name} sections`}>
        {items.map((i) => (
          <button key={i.id} type="button" role="tab" aria-selected={i.id === active.id} onClick={() => pick(i.id)}
            className={`hud-btn px-3 py-1 font-orbitron text-[10px] tracking-widest ${i.id === active.id ? 'active' : ''}`}>
            {i.label}
          </button>
        ))}
      </div>
      <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{active.hint}</div>
      {active.node}
    </div>
  );
}

export interface BarItem { id: string; label: string; badge?: number | string }

/** Land a SectionBar panel on a specific inner section: the drawer sets this before the panel mounts. */
export function openBarSection(name: string, id: string): void {
  try { sessionStorage.setItem(`jarvis.bar.${name}`, id); } catch { /* storage blocked: the first section opens */ }
}
export const savedBarSection = (name: string): string | null => {
  try { return sessionStorage.getItem(`jarvis.bar.${name}`); } catch { return null; }
};

// Controlled section bar for panels that share state across their sections.
export function SectionBar({ items, cur, onPick, label }: { items: BarItem[]; cur: string; onPick: (id: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} type="button" role="tab" aria-selected={i.id === cur} onClick={() => onPick(i.id)}
          className={`hud-btn px-3 py-1 font-orbitron text-[10px] tracking-widest ${i.id === cur ? 'active' : ''}`}>
          {i.label}{i.badge !== undefined && i.badge !== 0 && i.badge !== '' ? <span className="ml-1.5 text-[var(--alert)]">{i.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
