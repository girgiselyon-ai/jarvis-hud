import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface T { id: string; goal: string; status: string; outcome?: string; steps: unknown[]; plan: string[] }

export function HomeTasks() {
  const [tasks, setTasks] = useState<T[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch('/api/tasks', { headers: authHeaders() });
        if (!r.ok) throw new Error();
        setTasks((await r.json()).tasks ?? []);
        setErr('');
      } catch {
        setErr('task store unreachable');
      }
    };
    void load();
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, []);
  const live = tasks.filter((t) => ['queued', 'running', 'paused'].includes(t.status)).length;
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">01 // CURRENT TASKS</span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">{err || `${live} LIVE`}</span>
      </div>
      <div className="flex flex-col gap-1.5 font-mono-tech text-[11px]">
        {tasks.slice(0, 5).map((t) => (
          <div key={t.id} className="bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] flex items-center justify-between gap-2">
            <span className="truncate text-[var(--text-main)]">{t.goal}</span>
            <span className={`shrink-0 text-[10px] tracking-widest ${['queued', 'running'].includes(t.status) ? 'text-[var(--accent)]' : 'text-[var(--primary)]'}`}>
              {t.status.toUpperCase()}
              {t.outcome ? ` . ${t.outcome.toUpperCase()}` : ''}
            </span>
          </div>
        ))}
        {!tasks.length && !err && <span className="text-[var(--text-dim)]">no tasks yet. start one in the TASKS tab.</span>}
      </div>
    </div>
  );
}
