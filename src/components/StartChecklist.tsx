import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { FIRST_STEPS, stepsLeft, type StepId } from '../lib/navTools';

const KEY = 'jarvis.first.done';
const readDone = (): Partial<Record<StepId, boolean>> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };

/** Three short first steps on HOME. Google is checked against the real connection; the other two tick when you do them. Hides itself when done or dismissed. */
export function StartChecklist() {
  const [done, setDone] = useState(readDone);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('jarvis.first.hidden') === '1'; } catch { return false; } });
  useEffect(() => {
    const mark = (id: StepId) => setDone((d) => { if (d[id]) return d; const n = { ...d, [id]: true }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; });
    void fetch('/api/companion?gwstatus=1', { headers: authHeaders() }).then((r) => r.json()).then((j) => { if (j?.connected) mark('google'); }).catch(() => undefined);
    const onChat = () => mark('voice');
    const onBell = (e: Event) => { if ((e.target as HTMLElement | null)?.closest?.('#notifBell')) mark('approvals'); };
    window.addEventListener('jarvis:user-message', onChat);
    document.addEventListener('click', onBell, true);
    return () => { window.removeEventListener('jarvis:user-message', onChat); document.removeEventListener('click', onBell, true); };
  }, []);
  if (hidden || stepsLeft(done) === 0) return null;
  return (
    <div className="hud-panel px-3.5 py-2.5 flex flex-col gap-1.5" aria-label="First steps">
      <div className="flex items-center justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">FIRST STEPS . {stepsLeft(done)} LEFT</span>
        <button type="button" className="hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest" onClick={() => { setHidden(true); try { localStorage.setItem('jarvis.first.hidden', '1'); } catch { /* ignore */ } }}>HIDE</button>
      </div>
      {FIRST_STEPS.map((s) => (
        <a key={s.id} href={`#${s.where}`} className="font-mono-tech text-[11px] text-[var(--text-main)]">
          <span className={done[s.id] ? 'text-[var(--primary)]' : 'text-[var(--text-dim)]'}>{done[s.id] ? '[x]' : '[ ]'}</span> {s.text}
        </a>
      ))}
    </div>
  );
}
