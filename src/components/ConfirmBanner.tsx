import { canUndo, undoLast, useProjects } from '../lib/projects';
import { resolveConfirm, usePending } from '../lib/confirm';
import { logTerminal } from '../lib/store';

export function ConfirmBanner() {
  useProjects();
  const p = usePending();
  const undo = canUndo();
  const btn = 'hud-btn px-3 py-1 font-orbitron text-[10px] tracking-widest';
  if (!p && !undo) return null;
  return (
    <div className="flex flex-col gap-2">
      {p && (
        <div role="alertdialog" className="hud-panel corner-brackets p-3 flex items-center justify-between gap-3 flex-wrap" style={{ borderColor: 'var(--danger,#ff2a55)' }}>
          <div className="font-mono-tech text-xs">
            <div className="font-orbitron text-[11px] tracking-widest text-[var(--danger,#ff2a55)]">CONFIRMATION NEEDED: {p.title}</div>
            <div className="text-[var(--text-dim)]">{p.detail} Expires in 90 seconds.</div>
          </div>
          <div className="flex gap-2">
            <button className={btn} onClick={() => { const r = resolveConfirm(true); void Promise.resolve(r).then((say) => logTerminal(`CONFIRMED: ${say}`, 'info')); }}>CONFIRM</button>
            <button className={btn} onClick={() => { const r = resolveConfirm(false); void Promise.resolve(r).then((say) => logTerminal(`CONFIRMATION ${say.toUpperCase()}`, 'info')); }}>CANCEL</button>
          </div>
        </div>
      )}
      {undo && (
        <div className="flex items-center gap-2 font-mono-tech text-[11px] text-[var(--text-dim)]">
          <button className={btn} onClick={() => undoLast()}>UNDO</button>
          <span className="truncate">last change: {undo}</span>
        </div>
      )}
    </div>
  );
}
