import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { useLocalApprovals } from './LocalApprovals';

interface S { waiting: number | null; live: number | null; total: number | null; fail24: number | null }

/** One line that is always there: approvals waiting, providers up, failures in the last 24h. A dash means unknown, never a made-up zero. */
export function StatusStrip() {
  const [s0, setS] = useState<S>({ waiting: null, live: null, total: null, fail24: null });
  const local = useLocalApprovals().count;
  const s: S = { ...s0, waiting: s0.waiting === null ? (local ? local : null) : s0.waiting + local };
  useEffect(() => {
    const load = async () => {
      const next: Partial<S> = {};
      try {
        const r = await fetch('/api/companion?inbox=1', { headers: authHeaders() });
        if (r.ok) { const j = await r.json(); if (typeof j.total === 'number') next.waiting = j.total; }
      } catch { /* keep last */ }
      try {
        const r = await fetch('/api/network', { headers: authHeaders() });
        if (r.ok) {
          const j = await r.json();
          const p: Array<{ policy?: { enabled?: boolean }; state?: string; health?: { fail24h?: number } }> = Array.isArray(j.providers) ? j.providers : [];
          next.live = p.filter((x) => x.policy?.enabled && x.state === 'ready').length;
          next.total = p.length;
          next.fail24 = p.reduce((a, x) => a + (x.health?.fail24h ?? 0), 0);
        }
      } catch { /* keep last */ }
      setS((o) => ({ ...o, ...next }));
    };
    void load();
    const t = setInterval(() => void load(), 30000);
    window.addEventListener('jarvis:inbox-refresh', load);
    return () => { clearInterval(t); window.removeEventListener('jarvis:inbox-refresh', load); };
  }, []);
  const d = (v: number | null) => (v === null ? '-' : String(v));
  const chip = 'hud-btn px-2 py-1';
  return (
    <div className="relative z-10 flex flex-wrap items-center gap-1.5 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]" role="status" aria-label="Status">
      <button type="button" className={chip} title="Open the approvals drawer" onClick={() => document.getElementById('notifBell')?.click()}>
        WAITING FOR YOU <b className={s.waiting ? 'text-[var(--alert)]' : 'text-[var(--text-main)]'}>{d(s.waiting)}</b>
      </button>
      <a className={chip} href="#settings/providers" title="Provider health">PROVIDERS UP <b className="text-[var(--text-main)]">{d(s.live)}/{d(s.total)}</b></a>
      <a className={chip} href="#settings/providers" title="Failed provider calls in the last 24 hours">FAILED 24H <b className={s.fail24 ? 'text-[var(--alert)]' : 'text-[var(--text-main)]'}>{d(s.fail24)}</b></a>
    </div>
  );
}
