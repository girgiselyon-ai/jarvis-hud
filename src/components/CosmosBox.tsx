import { useState, type ReactNode } from 'react';

const KEY = 'jarvis.cosmos.boxes';
type St = Record<string, 'open' | 'collapsed' | 'hidden'>;
const read = (): St => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as St; } catch { return {}; } };

/** Cosmos side boxes: tap a box header to fold it up (the boxes below rise), chips bring hidden boxes back. Saved per browser. */
export function CosmosBoxes({ boxes, label }: { boxes: Array<{ id: string; title: string; node: ReactNode }>; label: string }) {
  const [st, setSt] = useState<St>(read);
  const put = (id: string, v: St[string]): void => {
    const n = { ...st, [id]: v };
    setSt(n);
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* private mode */ }
  };
  const of = (id: string): St[string] => st[id] ?? 'open';
  const put2 = (next: St): void => { setSt(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ } };
  return (
    <>
      <div className="cosmos-chips" role="toolbar" aria-label={label}>
        {boxes.map((b) => (
          <button key={b.id} type="button" aria-pressed={of(b.id) !== 'hidden'} className={`hud-btn cosmos-chip ${of(b.id) !== 'hidden' ? 'active' : ''}`} onClick={() => { const next = of(b.id) === 'hidden' ? 'open' : 'hidden'; const reset: St = {}; for (const x of boxes) reset[x.id] = 'hidden'; put2(next === 'hidden' ? reset : { ...reset, [b.id]: 'open' }); }}>
            {of(b.id) === 'hidden' ? '+' : '-'} {b.title}
          </button>
        ))}
      </div>
      {/* One panel at a time: a second one would sit on top of the first and on the cosmos behind it. */}
      {boxes.filter((b) => of(b.id) !== 'hidden').slice(0, 1).map((b) => (
        <div
          key={b.id}
          className={`cb ${of(b.id) === 'collapsed' ? 'collapsed' : ''}`}
          onClick={(e) => { if ((e.target as HTMLElement).closest('.panel-header')) put(b.id, of(b.id) === 'collapsed' ? 'open' : 'collapsed'); }}
        >
          {b.node}
        </div>
      ))}
    </>
  );
}
