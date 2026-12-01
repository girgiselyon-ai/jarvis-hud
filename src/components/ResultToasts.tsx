import { dismissResult, useResults } from '../lib/toast';

/** Result line for every approval or completed action. Success is emerald, failure red. Click to dismiss. */
export function ResultToasts() {
  const notes = useResults();
  if (notes.length === 0) return null;
  return (
    <div className="fixed bottom-16 lg:bottom-4 right-3 z-[70] flex flex-col gap-1.5 max-w-[min(92vw,360px)]" role="status" aria-live="polite" data-result-toasts>
      {notes.map((n) => (
        <button key={n.id} type="button" onClick={() => dismissResult(n.id)} className="hud-panel text-left px-3 py-2 font-mono-tech text-[11px]"
          style={{ background: '#05070d', borderColor: n.ok ? '#10b981' : '#ff2a55', color: n.ok ? '#10b981' : '#ff2a55' }}>
          <span className="font-orbitron tracking-widest text-[10px]">{n.ok ? 'DONE' : 'FAILED'}</span> <span className="text-[var(--text-main)]">{n.text}</span>
        </button>
      ))}
    </div>
  );
}
