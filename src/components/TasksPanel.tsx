import { useCallback, useEffect, useRef, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Step { n: number; title: string; result: string; model?: string }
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

const field = 'min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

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
              {t.outcome === 'unverified' ? ' . UNVERIFIED' : ''}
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
      <PromisesSection />
    </div>
  );
}

interface PromiseItem { id: string; text: string; who: string; dueAt: string | null; status: string; createdAt: string; outcome?: string | null; nudged?: boolean }
const postCompanion = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return r.json();
};

/** Stage 12: open promises. Agreed-but-not-done stays open until Elyon closes it (kept or dropped);
 *  a due promise re-surfaces in the NOTIFY bell. JARVIS only proposes; he approves, edits or rejects. */
function PromisesSection() {
  const [open, setOpen] = useState<PromiseItem[]>([]);
  const [proposed, setProposed] = useState<PromiseItem[]>([]);
  const [closed, setClosed] = useState<PromiseItem[]>([]);
  const [text, setText] = useState('');
  const [who, setWho] = useState('jarvis');
  const [due, setDue] = useState('');
  const [msg, setMsg] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const refresh = async () => { const j = await postCompanion({ action: 'promise_list' }); if (j.ok) { setOpen(j.open ?? []); setProposed(j.proposed ?? []); setClosed(j.closed ?? []); } };
  useEffect(() => { void refresh(); }, []);
  const add = async () => { const j = await postCompanion({ action: 'promise_add', text, who, dueAt: due || null }); setMsg(j.ok ? 'Saved. It stays open until you close it.' : String(j.error ?? 'refused')); if (j.ok) { setText(''); setDue(''); } await refresh(); };
  const decide = async (p: PromiseItem, approve: boolean) => { const j = await postCompanion({ action: 'promise_decide', id: p.id, approve, ...(approve && drafts[p.id] !== undefined ? { text: drafts[p.id] } : {}) }); setMsg(j.ok ? (approve ? 'Approved. Now tracked as open.' : 'Rejected.') : String(j.error ?? 'failed')); await refresh(); };
  const close = async (p: PromiseItem, outcome: string) => { if (outcome === 'dropped' && !window.confirm(`Drop this promise?\n\n${p.text}`)) return; const j = await postCompanion({ action: 'promise_close', id: p.id, outcome }); setMsg(j.ok ? (outcome === 'kept' ? 'Kept. Closed.' : 'Dropped. Closed.') : String(j.error ?? 'failed')); await refresh(); };
  const overdue = (p: PromiseItem) => p.dueAt && new Date(p.dueAt).getTime() <= Date.now();
  return (
    <div className="border-t border-[rgba(var(--primary-rgb),0.2)] pt-2.5 mt-1 flex flex-col gap-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">OPEN PROMISES</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{open.length} open . agreed but not done stays here until you close it; due ones ring the NOTIFY bell</span>
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        <input className={`${field} flex-1 min-w-[200px]`} placeholder="a promise: who owes what (max 300 chars)" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
        <select className={field} value={who} onChange={(e) => setWho(e.target.value)}><option value="jarvis">JARVIS owes it</option><option value="user">I owe it</option></select>
        <input className={field} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} title="Optional due time" />
        <button className={btn} disabled={text.trim().length < 4} onClick={() => void add()}>ADD</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {proposed.map((p) => (
        <div key={p.id} className="border border-[var(--primary)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          <span className="text-[var(--primary)]">JARVIS PROPOSES A PROMISE ({p.who === 'user' ? 'YOU OWE IT' : 'JARVIS OWES IT'}){p.dueAt ? ` . DUE ${p.dueAt.slice(0, 16).replace('T', ' ')}` : ''}</span>
          <input className={`${field} w-full`} maxLength={300} value={drafts[p.id] ?? p.text} onChange={(x) => setDrafts({ ...drafts, [p.id]: x.target.value })} aria-label="Edit before approving" />
          <div className="flex gap-2"><button className={btn} onClick={() => void decide(p, true)}>APPROVE</button><button className={btn} onClick={() => void decide(p, false)}>REJECT</button></div>
        </div>
      ))}
      {open.length === 0 && proposed.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No open promises. JARVIS can propose them from chat, or add one yourself.</div>}
      {open.map((p) => (
        <div key={p.id} className={`border rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1 ${overdue(p) ? 'border-[var(--warn,#ffbe3c)]' : 'border-[rgba(var(--primary-rgb),0.2)]'}`}>
          <span className="text-[var(--text-main)]">{p.who === 'user' ? 'YOU' : 'JARVIS'}: {p.text}</span>
          <div className="flex gap-3 flex-wrap items-center text-[var(--text-dim)]">
            <span>{p.dueAt ? `${overdue(p) ? 'OVERDUE since' : 'due'} ${p.dueAt.slice(0, 16).replace('T', ' ')}` : 'no due date'}{p.nudged ? ' . bell rang' : ''}</span>
            <span className="flex gap-2"><button className="text-[var(--primary)]" onClick={() => void close(p, 'kept')}>KEPT</button><button className="text-[var(--alert)]" onClick={() => void close(p, 'dropped')}>DROP</button></span>
          </div>
        </div>
      ))}
      {closed.length > 0 && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">lately closed: {closed.map((c) => `${c.outcome === 'kept' ? '+' : '-'} ${c.text.slice(0, 40)}`).join(' . ')}</div>}
    </div>
  );
}
