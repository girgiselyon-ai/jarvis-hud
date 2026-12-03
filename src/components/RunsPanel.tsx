import { useEffect, useRef, useState } from 'react';
import { authHeaders, listRegistry, useProjects } from '../lib/projects';
import { crewSummary } from '../lib/roster';
import { pumpRun } from '../lib/runPump';

interface Step { n: number; kind: string; text: string; result?: string; model?: string; provider?: string }
interface Run { project?: string; mode?: string; files?: string[]; folder?: string; id: string; goal: string; agent: string; status: string; maxSteps: number; steps: Step[]; report?: string; title?: string; saved?: string; error?: string; taskType?: string; children?: string[]; parentRun?: string }

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}

export function RunsPanel() {
  const [goal, setGoal] = useState('');
  const [agentId, setAgentId] = useState('');
  const { projects } = useProjects();
  const [projId, setProjId] = useState('');
  const [mode, setMode] = useState<'research' | 'build' | 'crew'>('research');
  const [runs, setRuns] = useState<Run[]>([]);
  const [maxActive, setMaxActive] = useState(2);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState('');
  const loop = useRef<Record<string, boolean>>({});
  const agents = listRegistry().filter((x) => x.kind === 'agent' && x.status === 'approved' && !x.needs);

  const refresh = async () => { const { j } = await post({ action: 'run_list' }); if (Array.isArray(j.runs)) setRuns(j.runs); if (j.maxActive) setMaxActive(Number(j.maxActive)); };
  useEffect(() => { void refresh(); }, []);

  const drive = async (id: string) => {
    if (loop.current[id]) return;
    loop.current[id] = true;
    try {
      await pumpRun(id, {
        onUpdate: (run) => setRuns((rs) => rs.map((r) => (r.id === id ? run : r))),
        onWait: (note) => setMsg(note),
      });
    } finally { loop.current[id] = false; void refresh(); }
  };

  const start = async () => {
    setMsg('');
    const { ok, j } = await post({ action: 'run_start', goal, agentId: agentId || undefined, mode, project: (() => { const p: any = projects.find((x) => x.id === projId); return p ? { name: p.name, note: p.note, contextSummary: p.contextSummary, goals: p.goals, techStack: p.techStack } : undefined; })() });
    if (!ok) { setMsg(String(j.error ?? 'refused')); return; }
    setGoal(''); setOpen(String(j.id)); await refresh();
    const kids: string[] = Array.isArray(j.children) ? j.children.map((x: unknown) => String(x)) : [];
    if (kids.length) {
      void (async () => {
        await Promise.all(kids.map((k) => drive(k)));
        await fetch('/api/tasks', { headers: authHeaders() }).catch(() => {});
        await refresh();
      })();
      return;
    }
    void drive(String(j.id));
  };
  const stop = async (id: string) => { await post({ action: 'run_stop', id }); await refresh(); };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">12 // AGENT RUNNER (MULTI-STEP JOBS)</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">research: search, read, report . build: writes files into Drive JARVIS/projects/ (view only, never run) . stop any time</span>
      </div>
      <textarea value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Job goal, e.g. Compare three free vector databases for a small app, with sources" className="min-h-[70px] w-full min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 font-mono-tech text-xs text-[var(--text-main)] outline-none" />
      <div className="flex gap-2 items-center flex-wrap">
        <select value={mode} onChange={(e) => setMode(e.target.value as 'research' | 'build' | 'crew')} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] min-w-0 max-w-full">
          <option value="research">Research</option>
          <option value="build">Build project</option>
          <option value="crew">Crew (parallel)</option>
        </select>
        <select value={projId} onChange={(e) => setProjId(e.target.value)} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] min-w-0 max-w-full">
          <option value="">No project</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {mode !== 'crew' && <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] min-w-0 max-w-full">
          <option value="">{mode === 'build' ? 'Project builder' : 'Web researcher'}</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>}
        <button className="hud-btn px-3 py-1.5 font-orbitron text-[10px] tracking-widest" disabled={goal.trim().length < 5} onClick={start}>START JOB</button>
        <label className="font-mono-tech text-[10px] text-[var(--text-dim)] flex items-center gap-1">MAX PARALLEL
          <select value={maxActive} onChange={(e) => { const v = Number(e.target.value); setMaxActive(v); void post({ action: 'runner_settings', maxActive: v }); }} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-1 py-0.5 text-[var(--text-main)]">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)] min-w-0 break-words">Build files are created inside JARVIS/projects only (create-only, DLP, nothing is executed or deployed). Open them from FILES.</span>
      </div>
      <div className="font-mono-tech text-[10px] text-[var(--text-dim)] break-words">RESEARCH: web search, read the pages, write a report with sources. BUILD PROJECT: web dev, design, app or system plan, written as files only. CREW: the orchestrator splits the goal across the matching specialists, they run in parallel up to MAX PARALLEL, and their reports merge into one. Free keys share one brain: parallel runs wait their turn instead of failing; paid keys run truly in parallel. The cap never enables spend.</div>
      {goal.trim().length >= 5 && <div className="font-mono-tech text-[10px] text-[var(--primary)] break-words">ORCHESTRATOR: {crewSummary(goal)}</div>}
      {msg && <div className="font-mono-tech text-[11px] text-[var(--warn,#ffbe3c)]">{msg}</div>}
      {runs.map((r) => (
        <div key={r.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5">
          <div className="flex justify-between gap-2 flex-wrap items-center">
            <button className="text-left font-mono-tech text-xs text-[var(--text-main)]" onClick={() => setOpen(open === r.id ? '' : r.id)}>{r.goal.slice(0, 90)}</button>
            <span className="font-mono-tech text-[10px] text-[var(--primary)]">{r.status.toUpperCase()} . {r.mode === 'crew' ? 'crew coordinator' : `${r.steps.length}/${r.maxSteps} steps`} . {r.agent}{r.project ? ` . project ${r.project}` : ''}{r.mode === 'build' ? ` . ${r.files?.length ?? 0} files` : ''}</span>
          </div>
          {open === r.id && (
            <div className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">
              {r.mode === 'crew' && (r.children ?? []).map((cid) => { const c = runs.find((x) => x.id === cid); return <div key={cid} className="text-[10px]">CREW: {c ? `${c.agent} - ${c.status.toUpperCase()} (${c.steps.length}/${c.maxSteps} steps)` : cid}</div>; })}
              {r.taskType && <div className="text-[10px]">TASK TYPE: {r.taskType.toUpperCase()} — brains strong at it go first (your ORDER), the env brain is the final fallback.</div>}
              {r.steps.map((s) => <div key={s.n}>{s.n}. {s.kind.toUpperCase()}{s.provider || s.model ? ` [${[s.provider, s.model].filter(Boolean).join(' · ')}]` : ''}: {s.text.slice(0, 120)}</div>)}
              {r.error && <div className="text-red-400">{r.error}</div>}
              {r.report && <pre className="whitespace-pre-wrap text-[var(--text-main)] max-h-72 overflow-auto bg-black/30 p-2 rounded">{r.report}</pre>}
              {r.saved && <div>{r.saved}</div>}
              <div className="flex gap-2">
                {r.status === 'running' && <button className="hud-btn px-2 py-1 text-[10px]" onClick={() => stop(r.id)}>STOP</button>}
                {r.status === 'running' && <button className="hud-btn px-2 py-1 text-[10px]" onClick={() => drive(r.id)}>RESUME</button>}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
