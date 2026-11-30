import { setView, useView, type View } from '../lib/view';

const OPTS: Array<{ id: View; label: string; hint: string }> = [
  { id: 'framed', label: 'FRAMED', hint: 'cosmos in a small frame, core in the middle' },
  { id: 'centered', label: 'CENTERED', hint: 'cosmos big in the middle, panels around it' },
  { id: 'full', label: 'FULL SCREEN', hint: 'cosmos fills the whole page' },
];

/** Three view buttons. Story Mode keeps running inside whichever view is chosen. */
export function ViewSwitch() {
  const v = useView();
  return (
    <span className="inline-flex items-center gap-1" role="group" aria-label="View">
      <span className="text-[var(--text-dim)] tracking-widest">VIEW</span>
      {OPTS.map((o) => (
        <button key={o.id} type="button" title={o.hint} aria-pressed={v === o.id} onClick={() => setView(o.id)} className={`hud-btn px-2 py-0.5 tracking-widest ${v === o.id ? 'active' : ''}`}>{o.label}</button>
      ))}
    </span>
  );
}
