import { useEffect, useRef, useState } from 'react';
import { addRenderer } from '../lib/frameLoop';
import { renderRadar, type RadarBlip } from '../lib/renderers';
import { authHeaders } from '../lib/projects';
import { runtime } from '../lib/runtime';

const ago = (iso?: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

interface Stats { running: number; blips: RadarBlip[]; req24: number; fail24: number; spend: number; limit: number; lastErr: string; lastRoutine: string; contacts: number }
const EMPTY: Stats = { running: 0, blips: [], req24: 0, fail24: 0, spend: 0, limit: 0, lastErr: '', lastRoutine: '', contacts: 0 };

/** Live gateway radar: every blip is a real provider, agent or running task. */
export function SonarPanel(_props: { showTerminal?: boolean }) {
  const radarRef = useRef<HTMLCanvasElement>(null);
  const blips = useRef<RadarBlip[]>([]);
  const [st, setSt] = useState<Stats>(EMPTY);
  const [err, setErr] = useState('');
  const [audit, setAudit] = useState<Array<{ at: string; type: string; target: string; detail: string }>>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const [n, t] = await Promise.all([
          fetch('/api/network', { headers: authHeaders() }).then((r) => r.json()),
          fetch('/api/tasks', { headers: authHeaders() }).then((r) => r.json()),
        ]);
        const provs: any[] = n.providers ?? [];
        const agents: any[] = (t.agents ?? []).filter((a: any) => a.status === 'approved');
        const live: any[] = (t.tasks ?? []).filter((x: any) => ['queued', 'running'].includes(x.status));
        const b: RadarBlip[] = [
          ...provs.filter((p) => p.policy.enabled).map((p, i, a) => ({ angle: (i / a.length) * Math.PI * 2, dist: 0.42, label: `provider ${p.name} (${String(p.state).replace(/_/g, ' ')})` })),
          ...agents.map((ag, i, a) => ({ angle: (i / Math.max(1, a.length)) * Math.PI * 2 + 0.5, dist: 0.68, label: `agent ${ag.name}` })),
          ...live.map((x, i, a) => ({ angle: (i / Math.max(1, a.length)) * Math.PI * 2 + 1.1, dist: 0.9, hot: true, label: `running task: ${String(x.goal).slice(0, 40)}` })),
        ];
        blips.current = b;
        runtime.radarContacts = b.map((x) => ({ angle: x.angle, dist: x.dist, label: x.label ?? '' }));
        let lastErr: { at: string; who: string } | null = null;
        for (const p of provs) {
          const e = p.health?.lastError;
          if (e && (!lastErr || e.at > lastErr.at)) lastErr = { at: e.at, who: p.name };
        }
        const ran = (t.routines ?? []).map((r: any) => ({ name: r.name, at: r.lastRunAt ?? r.lastRun ?? null })).filter((r: any) => r.at).sort((a: any, c: any) => (a.at < c.at ? 1 : -1))[0];
        setSt({
          running: live.length,
          blips: b,
          req24: provs.reduce((a, p) => a + (p.health?.ok24h ?? 0) + (p.health?.fail24h ?? 0), 0),
          fail24: provs.reduce((a, p) => a + (p.health?.fail24h ?? 0), 0),
          spend: n.spend?.day ?? 0,
          limit: n.global?.globalDailyLimitUsd ?? 0,
          lastErr: lastErr ? `${lastErr.who} ${ago(lastErr.at)}` : 'none',
          lastRoutine: ran ? `${ran.name} ${ago(ran.at)}` : 'none yet',
          contacts: b.length,
        });
        setAudit((n.audit ?? []).slice(0, 6));
        setErr('');
      } catch {
        setErr('gateway unreachable');
      }
    };
    void load();
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas) return;
    return addRenderer((now) => renderRadar(canvas, now, true, blips.current));
  }, []);

  const row = (k: string, v: string, warn = false) => (
    <div className="flex justify-between gap-2">
      <span className="text-[var(--text-dim)]">{k}</span>
      <span className={warn ? 'text-[var(--alert)]' : 'text-[var(--text-main)]'}>{v}</span>
    </div>
  );

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-1.5 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">00 // GATEWAY RADAR</span>
        <span className="font-mono-tech text-[10px] text-[var(--accent)]">{err || `${st.contacts} BLIPS`}</span>
      </div>
      <div className="flex items-center gap-3 bg-black/35 p-2 rounded-lg border border-[rgba(var(--primary-rgb),0.18)]">
        <div className="w-24 h-24 flex-shrink-0 relative">
          <canvas id="radarCanvas" ref={radarRef} className="w-full h-full block rounded-full" />
        </div>
        <div className="font-mono-tech text-[11px] space-y-1 flex-1 min-w-0">
          {row('RUNNING TASKS', String(st.running))}
          {row('REQUESTS 24H', `${st.req24} (${st.fail24} failed)`, st.fail24 > 0)}
          {row('SPEND TODAY', `$${st.spend.toFixed(3)} of $${st.limit}`)}
          {row('LAST ERROR', st.lastErr, st.lastErr !== 'none' && st.lastErr !== '')}
          {row('LAST ROUTINE', st.lastRoutine)}
        </div>
      </div>
      <div className="terminal-scroll max-h-[120px] overflow-y-auto bg-black/45 p-2 rounded-lg border border-[rgba(var(--primary-rgb),0.18)] font-mono-tech text-[10px] space-y-0.5">
        <div className="text-[var(--text-dim)]">REAL AUDIT LOG</div>
        {audit.map((a, i) => (
          <div key={i} className="truncate"><span className="text-[var(--text-dim)]">{a.at.slice(11, 16)}</span> <span className="text-[var(--primary)]">{a.type}</span> {a.target}</div>
        ))}
        {!audit.length && <div className="text-[var(--text-dim)]">no entries yet</div>}
      </div>
      <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">inner ring providers . middle agents (approved) . outer running tasks</div>
    </div>
  );
}
