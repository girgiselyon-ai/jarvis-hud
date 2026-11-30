import { useEffect, useState } from 'react';
import { useActivity } from '../lib/activity';
import { authHeaders } from '../lib/projects';
import { AuditLog } from './AuditLog';
import { SubTabs } from './TabFrame';

interface Health {
  lastSeen: string | null;
  lastOk: string | null;
  lastError: { at: string; detail: string } | null;
  ok24h: number;
  fail24h: number;
}
interface Prov {
  id: string;
  name: string;
  state: string;
  credential: { status: string } | null;
  health: Health;
}

const short = (t: string | null) => (t ? t.slice(5, 16).replace('T', ' ') : 'never');

export function ActivityPanel() {
  const act = useActivity();
  const [provs, setProvs] = useState<Prov[]>([]);
  const [brain, setBrain] = useState('groq');
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch('/api/network', { headers: authHeaders() });
        if (!r.ok) return;
        const j = (await r.json()) as { providers: Prov[]; brain: string };
        if (live) {
          setProvs(j.providers);
          setBrain(j.brain);
        }
      } catch {
        /* keep last */
      }
    };
    void load();
    const t = setInterval(load, 20000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const trace = (
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          LAST REQUEST TRACE {act.thinking && <span className="text-[var(--accent)]">(RUNNING)</span>}
        </div>
        {act.steps.length === 0 ? (
          <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">No request yet in this session. Send JARVIS a message and each real step appears here.</div>
        ) : (
          act.steps.map((s) => (
            <div key={s.id} className={`font-mono-tech text-[11px] border-l-2 pl-2 ${s.status === 'warn' ? 'border-[var(--alert)] text-[var(--alert)]' : 'border-[var(--primary)] text-[var(--text-main)]'}`}>
              <span className="text-[var(--text-dim)]">{s.at}</span> {s.label}
              <span className="block text-[10px] text-[var(--text-dim)] break-words">{s.detail}</span>
            </div>
          ))
        )}
      </div>
  );
  const conns = (
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">PROVIDER CONNECTIONS (brain: {brain})</div>
        {provs.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">Loading...</div>}
        {provs.map((p) => (
          <div key={p.id} className="rounded-lg border border-[rgba(var(--primary-rgb),0.2)] bg-black/30 px-2.5 py-1.5 font-mono-tech text-[11px]">
            <div className="flex justify-between">
              <span className="text-[var(--text-main)]">{p.name}</span>
              <span className={p.state === 'ready' ? 'text-[var(--primary)]' : p.state.startsWith('mock') ? 'text-[var(--alert)]' : 'text-[var(--text-dim)]'}>{p.state.replace('_', ' ').toUpperCase()}</span>
            </div>
            <div className="text-[10px] text-[var(--text-dim)]">
              last seen {short(p.health.lastSeen)} · last ok {short(p.health.lastOk)} · 24h ok {p.health.ok24h} / fail {p.health.fail24h}
            </div>
            {p.health.lastError && <div className="text-[10px] text-[var(--alert)] break-words">last error {short(p.health.lastError.at)}: {p.health.lastError.detail}</div>}
          </div>
        ))}
      </div>
  );
  return (
    <SubTabs name="activity" items={[
      { id: 'audit', label: 'AUDIT LOG', hint: 'Everything JARVIS did, newest first. Filter, search, export.', node: <AuditLog /> },
      { id: 'trace', label: 'LAST REQUEST', hint: 'The real steps of the latest request in this session.', node: trace },
      { id: 'conn', label: 'CONNECTIONS', hint: 'Each provider: last seen, last ok, failures in 24h.', node: conns },
    ]} />
  );
}
