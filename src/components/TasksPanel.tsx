import { useCallback, useEffect, useRef, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Step { n: number; title: string; result: string; mock: boolean; model?: string }
interface Task {
  id: string;
  goal: string;
  status: string;
  phase: string;
  plan: string[];
  steps: Step[];
  notes: { text: string }[];
  outcome?: string;
  error?: string;
  usedUsd: number;
  maxUsd: number;
  provider: string;
  agentName?: string | null;
}

const post = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return r.json();
};
const LIVE = ['queued', 'running'];

export function TasksPanel() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goal, setGoal] = useState('');
  const [note, setNote] = useState<Record<string, string>>({});
  const [agents, setAgents] = useState<{ id: string; name: string; status: string }[]>([]);
  const [agentId, setAgentId] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/tasks', { headers: authHeaders() });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { tasks: Task[]; agents?: { id: string; name: string; status: string }[] };
      setTasks(j.tasks);
      setAgents((j.agents ?? []).filter((a) => a.status === 'approved'));
      setErr('');
    } catch {
      setErr('Task store unreachable');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // The open page drives the engine: one checkpointed step per call while a task is live.
  useEffect(() => {
    const t = setInterval(async () => {
      if (busy.current) return;
      const live = tasks.find((x) => LIVE.includes(x.status));
      if (!live) return;
      busy.current = true;
      try {
        await post({ action: 'tick', id: live.id });
        await load();
      } finally {
        busy.current = false;
      }
    }, 1500);
    return () => clearInterval(t);
  }, [tasks, load]);

  const create = async () => {
    if (!goal.trim()) return;
    const j = await post({ action: 'create', goal, agentId: agentId || undefined });
    if (!j.ok) setErr(j.error ?? 'failed');
    setGoal('');
    await load();
  };
  const ctl = async (id: string, action: string, n?: string) => {
    await post({ action, id, note: n });
    if (action === 'steer') setNote((s) => ({ ...s, [id]: '' }));
    await load();
  };
  const field = 'min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
  const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">10 // BACKGROUND TASKS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">steps saved in Mongo . pause / stop / steer . all calls through the gateway</span>
      </div>
      <div className="flex gap-2 flex-wrap">
        <input className={`${field} flex-1`} placeholder="Goal for a new task" value={goal} maxLength={1000} onChange={(e) => setGoal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />
        <select className={field} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">no agent</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <button className={btn} onClick={() => void create()}>START</button>
      </div>
      {err && <div className="font-mono-tech text-xs text-[var(--danger,#f87171)]">{err}</div>}
      {tasks.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No tasks yet.</div>}
      {tasks.map((t) => (
        <div key={t.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button className="text-left font-mono-tech text-xs text-[var(--text-main)] flex-1" onClick={() => setOpen(open === t.id ? null : t.id)}>
              {t.goal}
            </button>
            <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">
              {t.status.toUpperCase()}
              {t.outcome === 'mock' ? ' . MOCK' : ''}
            </span>
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">
            step {t.steps.length}/{t.plan.length || '?'} . ${t.usedUsd.toFixed(3)} of ${t.maxUsd} . via {t.provider}{t.agentName ? ` . agent ${t.agentName}` : ''}
          </div>
          {t.error && <div className="font-mono-tech text-[11px] text-[var(--danger,#f87171)]">{t.error}</div>}
          {open === t.id && (
            <div className="flex flex-col gap-1.5">
              {t.plan.map((p, i) => (
                <div key={i} className="font-mono-tech text-[11px]">
                  <span className="text-[var(--primary)]">{i < t.steps.length ? '[x]' : '[ ]'} {i + 1}. {p}</span>
                  {t.steps[i] && <div className="text-[var(--text-dim)] pl-5">{t.steps[i].result}</div>}
                </div>
              ))}
              {t.notes.map((n, i) => (
                <div key={i} className="font-mono-tech text-[11px] text-[var(--text-dim)]">steer: {n.text}</div>
              ))}
            </div>
          )}
          {(LIVE.includes(t.status) || t.status === 'paused') && (
            <div className="flex gap-1.5 flex-wrap items-center">
              {t.status === 'paused' ? <button className={btn} onClick={() => void ctl(t.id, 'resume')}>RESUME</button> : <button className={btn} onClick={() => void ctl(t.id, 'pause')}>PAUSE</button>}
              <button className={btn} onClick={() => void ctl(t.id, 'stop')}>STOP</button>
              <input className={`${field} flex-1`} placeholder="Steer: add an instruction" value={note[t.id] ?? ''} maxLength={400} onChange={(e) => setNote((s) => ({ ...s, [t.id]: e.target.value }))} />
              <button className={btn} onClick={() => void ctl(t.id, 'steer', note[t.id])}>STEER</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
