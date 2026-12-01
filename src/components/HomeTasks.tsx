import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface T { id: string; goal: string; status: string; outcome?: string; steps: unknown[]; plan: string[] }

/** A row opens that task in the TASKS tab: stash the id, ping the panel when it
 *  is already on screen, and jump to the tab. */
function openTask(id: string): void {
  try { sessionStorage.setItem('jarvis_open_task', id); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('jarvis:open-task', { detail: id }));
  window.location.hash = 'tasks/tasks';
}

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
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">03 // CURRENT TASKS</span>
        <span className="font-mono-tech text-[10px] text-[var(--primary)]">{err || `${live} LIVE`}</span>
      </div>
      <div className="flex flex-col gap-1.5 font-mono-tech text-[11px]">
        {tasks.slice(0, 5).map((t) => (
          <div key={t.id} role="button" tabIndex={0} title="Open this task in the TASKS tab"
            onClick={() => openTask(t.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTask(t.id); } }}
            className="bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] flex items-center justify-between gap-2 cursor-pointer hover:border-[rgba(var(--primary-rgb),0.45)] hover:bg-black/40 transition-colors">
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
