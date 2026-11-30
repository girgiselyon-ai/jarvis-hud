import { useMemo, useState } from 'react';
import { SECTIONS } from '../lib/guide';

export function GuidePanel() {
  const [q, setQ] = useState('');
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return SECTIONS;
    return SECTIONS.filter((x) => `${x.title} ${x.tags} ${x.lines.join(' ')}`.toLowerCase().includes(s));
  }, [q]);
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">GUIDE . HOW JARVIS WORKS</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="search the guide..."
          aria-label="search the guide"
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none w-full sm:w-72"
        />
      </div>
      <div className="flex flex-wrap gap-1.5 font-mono-tech text-[10px]">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#guide`} onClick={() => { setQ(''); document.getElementById(`g-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="hud-btn px-2 py-0.5">{s.title.split(':')[0].toUpperCase()}</a>
        ))}
      </div>
      {hits.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing matches "{q}".</div>}
      {hits.map((s) => (
        <section key={s.id} id={`g-${s.id}`} className="flex flex-col gap-1">
          <h3 className="font-orbitron text-[11px] font-bold tracking-widest text-[var(--primary)]">{s.title}</h3>
          {s.lines.map((l, i) => (
            <p key={i} className="font-mono-tech text-[11px] text-[var(--text-main)] leading-relaxed">{l}</p>
          ))}
        </section>
      ))}
    </div>
  );
}
