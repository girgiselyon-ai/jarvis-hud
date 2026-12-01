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
  kind?: string;
  report?: { verified: number; unverified: number; failedSources: number; sources: { url: string; title: string; error: string | null; verified: string[]; unverified: string[] }[] };
}

const post = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return r.json();
};
const LIVE = ['queued', 'running'];

export function TasksPanel({ autoAdvance = true }: { autoAdvance?: boolean } = {}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goal, setGoal] = useState('');
  const [note, setNote] = useState<Record<string, string>>({});
  const [agents, setAgents] = useState<{ id: string; name: string; status: string }[]>([]);
  const [agentId, setAgentId] = useState('');
  const [urls, setUrls] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const busy = useRef(false);

  // A task row elsewhere (home CURRENT TASKS) opens that task here.
  useEffect(() => {
    const fromStore = () => {
      try {
        const id = sessionStorage.getItem('jarvis_open_task');
        if (id) { sessionStorage.removeItem('jarvis_open_task'); setOpen(id); }
      } catch { /* private mode */ }
    };
    const onOpen = (e: Event) => setOpen(String((e as CustomEvent).detail));
    fromStore();
    window.addEventListener('jarvis:open-task', onOpen);
    return () => window.removeEventListener('jarvis:open-task', onOpen);
  }, []);

  const del = async (id: string) => {
    if (confirmDelete !== id) { setConfirmDelete(id); return; }
    setConfirmDelete(null);
    const r = await post({ action: 'delete', id, confirm: true });
    if (r.ok === false) setErr(String(r.error ?? 'delete failed'));
    if (open === id) setOpen(null);
    await load();
  };

  const [confirmClear, setConfirmClear] = useState(false);
  const finished = tasks.filter((t) => !LIVE.includes(t.status) && t.status !== 'paused');
  const clearFinished = async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setConfirmClear(false);
    const r = await post({ action: 'delete_finished', confirm: true });
    if (r.ok === false) setErr(String(r.error ?? 'clear failed'));
    setOpen(null);
    await load();
  };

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
    if (!autoAdvance) return;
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
  }, [tasks, load, autoAdvance]);

  const create = async () => {
    if (!goal.trim()) return;
    const j = await post({ action: 'create', goal, agentId: agentId || undefined, urls: urls.split('\n').map((u) => u.trim()).filter(Boolean) });
    if (!j.ok) setErr(j.error ?? 'failed');
    setGoal('');
    setUrls('');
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
        <span className="flex items-center gap-2">
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">steps saved in Mongo . pause / stop / steer . all calls through the gateway</span>
          {finished.length > 0 && (
            <button className={btn} title={confirmClear ? 'Press again to delete every finished task for good' : 'Delete all finished tasks in one click (asks once more, audited)'} onClick={() => void clearFinished()}>
              {confirmClear ? `SURE? DELETE ${finished.length}` : `CLEAR FINISHED (${finished.length})`}
            </button>
          )}
        </span>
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
      <textarea className={`${field} min-h-[52px]`} placeholder="Optional: source URLs, one per line (up to 5). With sources the task becomes deep research: every quote is checked against the saved page." value={urls} maxLength={2600} onChange={(e) => setUrls(e.target.value)} />
      {err && <div className="font-mono-tech text-xs text-[var(--danger,#ff2a55)]">{err}</div>}
      {tasks.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No tasks yet.</div>}
      {tasks.map((t) => (
        <div key={t.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button className="text-left font-mono-tech text-xs text-[var(--text-main)] flex-1" onClick={() => setOpen(open === t.id ? null : t.id)}>
              {t.goal}
            </button>
            <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">
              {t.status.toUpperCase()}
              {t.outcome === 'mock' ? ' . MOCK' : t.outcome === 'unverified' ? ' . UNVERIFIED' : ''}
            </span>
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">
            step {t.steps.length}/{t.plan.length || '?'} . ${t.usedUsd.toFixed(3)} of ${t.maxUsd} . via {t.provider}{t.agentName ? ` . agent ${t.agentName}` : ''}
          </div>
          {t.error && <div className="font-mono-tech text-[11px] text-[var(--danger,#ff2a55)]">{t.error}</div>}
          {open === t.id && (
            <div className="flex flex-col gap-1.5">
              {t.plan.map((p, i) => (
                <div key={i} className="font-mono-tech text-[11px]">
                  <span className="text-[var(--primary)]">{i < t.steps.length ? '[x]' : '[ ]'} {i + 1}. {p}</span>
                  {t.steps[i] && <div className="text-[var(--text-dim)] pl-5">{t.steps[i].result}</div>}
                </div>
              ))}
              {t.report && (
                <div className="font-mono-tech text-[11px] mt-1 flex flex-col gap-1">
                  <div className="text-[var(--primary)]">
                    REPORT . {t.report.verified} quote(s) verified . {t.report.unverified} unverified . {t.report.failedSources} source(s) unreadable
                  </div>
                  {t.report.sources.map((src, i) => (
                    <div key={i} className="text-[var(--text-dim)]">
                      {src.url} {src.error ? `(could not read: ${src.error})` : ''}
                      {src.verified.map((q, j) => (
                        <div key={'v' + j} className="pl-4">[VERIFIED] "{q}"</div>
                      ))}
                      {src.unverified.map((q, j) => (
                        <div key={'u' + j} className="pl-4 text-[var(--warn,#fbbf24)]">[NOT FOUND IN PAGE] "{q}"</div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {t.notes.map((n, i) => (
                <div key={i} className="font-mono-tech text-[11px] text-[var(--text-dim)]">steer: {n.text}</div>
              ))}
            </div>
          )}
          {!LIVE.includes(t.status) && t.status !== 'paused' && (
            <div className="flex gap-1.5 flex-wrap items-center">
              <button
                className={btn}
                title={confirmDelete === t.id ? 'Press again to delete this task for good' : 'Delete this task (asks once more)'}
                onClick={() => void del(t.id)}
              >
                {confirmDelete === t.id ? 'SURE?' : 'DELETE'}
              </button>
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
