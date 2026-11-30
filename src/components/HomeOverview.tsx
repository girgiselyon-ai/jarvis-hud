import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Props { go: (dest: 'chat' | 'work' | 'library' | 'settings', section?: string) => void }
interface Item { id: string; type: string; title: string }

const QUICK: { label: string; hint: string; dest: 'chat' | 'work' | 'library' | 'settings'; section?: string }[] = [
  { label: 'ASK JARVIS', hint: 'Open the chat', dest: 'chat' },
  { label: 'NEW TASK', hint: 'Tasks and routines', dest: 'work', section: 'tasks' },
  { label: 'OPEN FILES', hint: 'Files and File Studio', dest: 'library', section: 'files' },
  { label: 'PROVIDERS', hint: 'Health, keys, order', dest: 'settings', section: 'providers' },
];

/** Calm overview: what waits for you, how the providers are doing, quick starts. Read-only; every decision stays in its own screen. */
export function HomeOverview({ go }: Props) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [prov, setProv] = useState<{ label: string; state: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch('/api/companion?inbox=1', { headers: authHeaders() });
        const j = r.ok ? await r.json() : null;
        if (live) setItems(Array.isArray(j?.items) ? j.items : []);
      } catch { if (live) setItems(null); }
      try {
        const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'limits_get' }) });
        const j = r.ok ? await r.json() : null;
        if (live) setProv(Array.isArray(j?.providers) ? j.providers.map((p: any) => ({ label: String(p.label), state: String(p.state) })) : []);
      } catch { if (live) setProv(null); }
    })();
    return () => { live = false; };
  }, []);
  const bad = (s: string) => /red|limited|billing|error/i.test(s);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
      <section className="hud-panel p-3.5 flex flex-col gap-2" aria-label="Needs attention">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">NEEDS YOUR ATTENTION</span>
        {items === null && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Could not load the list. Open the NOTIFY bell above.</span>}
        {items && items.length === 0 && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing is waiting for you.</span>}
        {items && items.slice(0, 5).map((i) => (
          <span key={i.id} className="font-mono-tech text-[11px] text-[var(--text-main)]">&bull; {i.title}</span>
        ))}
        {items && items.length > 5 && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">+{items.length - 5} more in the NOTIFY bell.</span>}
        {items && items.length > 0 && <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Approve or reject from the NOTIFY bell. Nothing runs until you do.</span>}
      </section>
      <section className="hud-panel p-3.5 flex flex-col gap-2" aria-label="Status">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">STATUS</span>
        {prov === null && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Status not available right now.</span>}
        {prov && prov.length === 0 && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">No provider has been used yet.</span>}
        {prov && prov.map((p) => (
          <div key={p.label} className="flex justify-between font-mono-tech text-[11px]">
            <span className="text-[var(--text-main)]">{p.label}</span>
            <span style={{ color: bad(p.state) ? '#ff4d5e' : '#3dff9a' }}>{p.state.toUpperCase()}</span>
          </div>
        ))}
        <button type="button" className="hud-btn self-start px-2.5 py-1 font-mono-tech text-[10px] tracking-widest" onClick={() => go('settings', 'providers')}>DETAILS</button>
      </section>
      <section className="hud-panel p-3.5 flex flex-col gap-2 lg:col-span-2" aria-label="Quick actions">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">QUICK ACTIONS</span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {QUICK.map((q) => (
            <button key={q.label} type="button" className="hud-btn px-2 py-2.5 flex flex-col gap-0.5 text-left" onClick={() => go(q.dest, q.section)}>
              <span className="font-orbitron text-[10px] tracking-widest">{q.label}</span>
              <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{q.hint}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
