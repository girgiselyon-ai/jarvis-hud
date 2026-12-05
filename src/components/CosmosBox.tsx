import { useEffect, useRef, useState, type ReactNode } from 'react';
import { boxOf, hideAll, openOnly, setBox, useBoxes } from '../lib/cosmosBoxes';

export interface BoxDef { id: string; title: string; node?: ReactNode }

/**
 * Cosmos side boxes. The open/closed state lives in one shared store (src/lib/cosmosBoxes.ts),
 * so the panel menu in the top bar and the panels on the field always agree.
 * One panel at a time: opening a box hides every other one.
 */
export function CosmosBoxes({ boxes, label, chips = true }: { boxes: BoxDef[]; label: string; chips?: boolean }) {
  const st = useBoxes();
  const ids = boxes.map((b) => b.id);
  const of = (id: string) => boxOf(id, st);
  const shown = boxes.filter((b) => of(b.id) !== 'hidden').slice(0, 1);
  return (
    <>
      {chips && (
        <div className="cosmos-chips" role="toolbar" aria-label={label}>
          {boxes.map((b) => (
            <button
              key={b.id}
              type="button"
              aria-pressed={of(b.id) !== 'hidden'}
              className={`hud-btn cosmos-chip ${of(b.id) !== 'hidden' ? 'active' : ''}`}
              onClick={() => { if (of(b.id) === 'hidden') openOnly(b.id, ids); else hideAll(ids); }}
            >
              {of(b.id) === 'hidden' ? '+' : '-'} {b.title}
            </button>
          ))}
        </div>
      )}
      {shown.map((b) => (
        <div
          key={b.id}
          className={`cb ${of(b.id) === 'collapsed' ? 'collapsed' : ''}`}
          onClick={(e) => { if ((e.target as HTMLElement).closest('.panel-header')) setBox(b.id, of(b.id) === 'collapsed' ? 'open' : 'collapsed'); }}
        >
          {b.node}
        </div>
      ))}
    </>
  );
}

/**
 * One control in the top bar for every panel: the pills that used to float loose on the
 * canvas live in here now. Picking one opens it beside the field; picking the open one
 * closes it, so the field goes back to the cosmos alone.
 */
export function CosmosPanelMenu({ boxes }: { boxes: BoxDef[] }) {
  const st = useBoxes();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const ids = boxes.map((b) => b.id);
  const current = boxes.find((b) => boxOf(b.id, st) !== 'hidden');
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="panel-menu" ref={wrap}>
      <button type="button" className="hud-btn panel-menu-btn" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)}>
        PANELS{current ? ' .' : ''}
        {current && <span className="panel-menu-open" aria-hidden="true" />}
      </button>
      {open && (
        <div className="panel-menu-list" role="menu">
          {boxes.map((b) => {
            const on = boxOf(b.id, st) !== 'hidden';
            return (
              <button key={b.id} type="button" role="menuitemradio" aria-checked={on} className={`panel-menu-row ${on ? 'active' : ''}`}
                onClick={() => { if (on) hideAll(ids); else openOnly(b.id, ids); setOpen(false); }}>
                <span>{b.title}</span>
                <span className="panel-menu-state">{on ? 'OPEN' : 'CLOSED'}</span>
              </button>
            );
          })}
          <button type="button" role="menuitem" className="panel-menu-row" onClick={() => { hideAll(ids); setOpen(false); }}>
            <span>CLOSE ALL</span>
            <span className="panel-menu-state">cosmos only</span>
          </button>
        </div>
      )}
    </div>
  );
}
