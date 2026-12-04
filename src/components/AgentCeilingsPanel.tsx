import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

type Ceiling = { id: string; name: string; riskCeiling: string; runBudgetUsd: number; monthlyBudgetUsd: number };
type Signal = { id: string; name: string; runs: number; running: number; done: number; failed: number; stopped: number; steps: number; lastRunAt: string | null; refusals: number; failurePct: number | null };

const field = 'min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';

/** One POST to the companion API with a real deadline, so a slow or failing call can never leave the panel waiting. */
async function post(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; json: any }> {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const json = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json };
}
const why = (r: { ok: boolean; status: number; json: any }): string =>
  r.ok ? '' : String(r.json?.error ?? r.json?.detail ?? `HTTP ${r.status}`);

/**
 * The agent catalog as the owner sees it: the highest risk and the most spend each agent may reach (declared and
 * changeable here), then what each one actually did, computed on the server from the run and audit records.
 * One block, mounted on HELPERS > AGENT CEILINGS and on the AGENTS tab of REGISTRY, so a ceiling is changed in one
 * place and the numbers are read in one place. It always ends in one of three visible states: the agents, or a
 * named error with RETRY, or a load in progress. It never sits on a spinner with no way forward.
 */
export function AgentCeilings() {
  const [ceilings, setCeilings] = useState<Ceiling[]>([]);
  const [signals, setSignals] = useState<Signal[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const load = async (): Promise<void> => {
    setBusy(true);
    setErr('');
    try {
      const cat = await post({ action: 'agent_catalog' });
      if (!cat.ok) { setErr(`The agent catalog could not be read: ${why(cat)}.`); return; }
      const agents = Array.isArray(cat.json?.agents) ? (cat.json.agents as Ceiling[]) : [];
      if (!agents.length) { setErr('The agent catalog came back empty: no agent to show.'); return; }
      setCeilings(agents);
      // The signals are a second, independent read; if it fails the ceilings still work and the failure is named.
      const met = await post({ action: 'agent_metrics' });
      if (met.ok && Array.isArray(met.json?.agents)) setSignals(met.json.agents as Signal[]);
      else setSignals([]);
    } catch (e) {
      setErr(`The agent catalog did not answer: ${e instanceof Error ? e.message : 'network error'}.`);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const editCeiling = (id: string, patch: Partial<{ riskCeiling: string; runBudgetUsd: number; monthlyBudgetUsd: number }>) =>
    setCeilings((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const saveCeiling = async (c: Ceiling) => {
    setMsg('');
    try {
      const r = await post({ action: 'agent_ceiling_set', agent: c.id, riskCeiling: c.riskCeiling, runBudgetUsd: c.runBudgetUsd, monthlyBudgetUsd: c.monthlyBudgetUsd });
      const j = r.json;
      setMsg(r.ok && j?.ok ? `${c.name}: saved (${j.agent.riskCeiling}, $${j.agent.runBudgetUsd} a run, $${j.agent.monthlyBudgetUsd} a month).` : `${c.name}: not saved. ${why(r) || 'refused'}`);
      if (r.ok && Array.isArray(j?.agents)) setCeilings(j.agents as Ceiling[]);
      else await load();
    } catch (e) {
      setMsg(`${c.name}: not saved. ${e instanceof Error ? e.message : 'network error'}.`);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-1 font-mono-tech text-[10px]" aria-label="Agent ceilings">
        <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">AGENT CEILINGS // R0 read . R1 change inside JARVIS . R2 write to a connected account . R3 send or publish as you . R4 money, deletion, permissions</span>
        <span className="text-[var(--text-soft)]">The highest risk and the most spend each agent may reach, checked at every action. An approval cannot lift a ceiling. Default is R4 and $0 a month, so nothing that runs today is restricted until you lower one.</span>
        {ceilings.length > 0 && <span className="text-[var(--text-soft)]">{ceilings.length} agents in the catalog, read from the server just now. Each SAVE is one agent.</span>}
        {busy && ceilings.length === 0 && <span className="text-[var(--text-soft)]">Reading the agent catalog...</span>}
        {!busy && ceilings.length === 0 && !err && <span className="text-[var(--text-soft)]">The agent catalog is not loaded.</span>}
        {err && (
          <div className="flex flex-wrap items-center gap-2" role="alert">
            <span className="text-[var(--alert)]">{err}</span>
            <button type="button" className="hud-btn px-2.5 py-1 tracking-widest" disabled={busy} onClick={() => void load()}>{busy ? 'RETRYING...' : 'RETRY'}</button>
          </div>
        )}
        {ceilings.map((c) => (
          <div key={c.id} className="flex items-center gap-2 flex-wrap border border-[rgba(var(--primary-rgb),0.2)] rounded px-2 py-1">
            <span className="min-w-[170px] text-[var(--text-main)]">{c.name}</span>
            <select className={field} aria-label={`risk ceiling for ${c.name}`} value={c.riskCeiling} onChange={(e) => editCeiling(c.id, { riskCeiling: e.target.value })}>{['R0', 'R1', 'R2', 'R3', 'R4'].map((r) => <option key={r} value={r}>{r}</option>)}</select>
            <label className="flex items-center gap-1">RUN $<input className={`${field} w-20`} type="number" min="0" step="0.01" aria-label={`run budget for ${c.name}`} value={c.runBudgetUsd} onChange={(e) => editCeiling(c.id, { runBudgetUsd: Number(e.target.value) })} /></label>
            <label className="flex items-center gap-1">MONTH $<input className={`${field} w-20`} type="number" min="0" step="0.01" aria-label={`monthly budget for ${c.name}`} value={c.monthlyBudgetUsd} onChange={(e) => editCeiling(c.id, { monthlyBudgetUsd: Number(e.target.value) })} /></label>
            <button type="button" className="hud-btn px-2.5 py-1 tracking-widest" onClick={() => void saveCeiling(c)}>SAVE</button>
          </div>
        ))}
        {msg && <span className="text-[var(--primary)]">{msg}</span>}
      </div>
      {signals.length > 0 && (
        <div className="flex flex-col gap-1 font-mono-tech text-[10px]" aria-label="Agent signals">
          <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">AGENT SIGNALS // COMPUTED FROM THE RUN AND AUDIT RECORDS</span>
          {signals.map((m) => (
            <div key={m.id} className="flex items-center gap-2 flex-wrap border-b border-[rgba(var(--primary-rgb),0.15)] py-0.5">
              <span className="min-w-[170px] text-[var(--text-main)]">{m.name}</span>
              <span className="text-[var(--text-soft)]">{m.runs === 0 ? 'never ran'
                : `${m.runs} runs · ${m.done} done · ${m.failed} failed · ${m.stopped} stopped${m.running ? ` · ${m.running} running` : ''} · ${m.steps} steps${m.failurePct == null ? '' : ` · ${m.failurePct}% failed`}${m.lastRunAt ? ` · last ${String(m.lastRunAt).slice(0, 10)}` : ''}`}{m.refusals ? ` · ${m.refusals} refused` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** HELPERS > AGENT CEILINGS: the same block as its own panel, one click from the agents it governs. */
export function AgentCeilingsPanel() {
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">AGENT CEILINGS . RISK AND SPEND</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-soft)]">Every agent in the catalog, the highest risk it may reach and the most it may spend. Saved one agent at a time.</span>
      </div>
      <AgentCeilings />
    </div>
  );
}
