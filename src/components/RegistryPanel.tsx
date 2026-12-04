import { useEffect, useState } from 'react';
import { filterRegistry } from '../lib/creation';
import {
  draftItem,
  listRegistry,
  removeItem,
  setItemStatus,
  useProjects,
  type RegistryKind,
} from '../lib/projects';
import { logTerminal } from '../lib/store';
import { importCatalog, authHeaders, type CatalogEntry } from '../lib/projects';
import catalog from '../data/catalog.json';

const KINDS: { kind: RegistryKind; label: string }[] = [
  { kind: 'skill', label: 'SKILLS' },
  { kind: 'agent', label: 'AGENTS' },
  { kind: 'plugin', label: 'PLUGINS' },
];

export function RegistryPanel() {
  useProjects();
  const [tab, setTab] = useState<RegistryKind>('skill');
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  const [filterProvider,setFilterProvider]=useState('');
  const [readiness,setReadiness]=useState('');
  const [license,setLicense]=useState('');
  const clearFilters=()=>{setQuery('');setStatus('');setFilterProvider('');setReadiness('');setLicense('');};
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [authRef, setAuthRef] = useState('');
  const [imp, setImp] = useState('');
  const importAll = () => {
    const added = importCatalog(catalog as CatalogEntry[]);
    setImp(added.length ? `Added ${added.length} items as APPROVED (your decision). ${added.filter((a) => a.needs).length} of them need an MCP client or agent runner and cannot run yet.` : 'Base library already imported.');
    for (const a of added) {
      void fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'log_settings_save', scope: 'catalog', detail: `import ${a.catalogId} ${a.kind} approved ${a.license ?? ''}`.slice(0, 150) }) });
    }
  };
  // The agent catalog: the highest risk and spend each agent may reach, declared and changeable here.
  const [ceilings, setCeilings] = useState<Array<{ id: string; name: string; riskCeiling: string; runBudgetUsd: number; monthlyBudgetUsd: number }>>([]);
  const [ceilingMsg, setCeilingMsg] = useState('');
  // Per-agent signals, computed on the server from the run and audit records (no side counters).
  const [signals, setSignals] = useState<Array<{ id: string; name: string; runs: number; running: number; done: number; failed: number; stopped: number; steps: number; lastRunAt: string | null; refusals: number; failurePct: number | null }>>([]);
  const loadCeilings = async () => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'agent_catalog' }) });
    const j = await r.json().catch(() => ({}));
    if (Array.isArray(j.agents)) setCeilings(j.agents);
  };
  useEffect(() => { void loadCeilings(); }, []);
  useEffect(() => {
    (async () => {
      const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'agent_metrics' }) });
      const j = await r.json().catch(() => ({}));
      if (Array.isArray(j.agents)) setSignals(j.agents);
    })();
  }, []);
  const editCeiling = (id: string, patch: Partial<{ riskCeiling: string; runBudgetUsd: number; monthlyBudgetUsd: number }>) =>
    setCeilings((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const saveCeiling = async (c: { id: string; name: string; riskCeiling: string; runBudgetUsd: number; monthlyBudgetUsd: number }) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'agent_ceiling_set', agent: c.id, riskCeiling: c.riskCeiling, runBudgetUsd: c.runBudgetUsd, monthlyBudgetUsd: c.monthlyBudgetUsd }) });
    const j = await r.json().catch(() => ({}));
    setCeilingMsg(j.ok ? `${c.name}: saved (${j.agent.riskCeiling}, $${j.agent.runBudgetUsd} a run, $${j.agent.monthlyBudgetUsd} a month).` : String(j.error ?? 'refused'));
    await loadCeilings();
  };
  const allItems=listRegistry().filter(item=>item.kind===tab);
  const items = filterRegistry(listRegistry(),tab,{query,status,provider:filterProvider,readiness,license});
  const providers=[...new Set(allItems.map(x=>x.provider||'none'))].sort();
  const licenses=[...new Set(allItems.map(x=>x.license||'not listed'))].sort();
  const withConnection = tab !== 'skill';
  const field =
    'min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">
          05 // SKILLS . AGENTS . PLUGINS
        </span>
        <div className="flex gap-1.5">
          {KINDS.map(({ kind, label }) => (
            <button
              key={kind}
              type="button"
              onClick={() => {setTab(kind);setFilterProvider('');setLicense('');}}
              className={`px-2.5 py-1 rounded-lg border font-mono-tech text-[10px] tracking-widest ${
                tab === kind
                  ? 'border-[rgba(var(--primary-rgb),0.6)] text-[var(--primary)] bg-[rgba(var(--primary-rgb),0.1)]'
                  : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'
              }`}
            >
              {label} {listRegistry().filter((item) => item.kind === kind).length}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[10px]">
        <button type="button" className="hud-btn px-2.5 py-1 tracking-widest" onClick={importAll}>IMPORT BASE LIBRARY ({(catalog as unknown[]).length})</button>
        <span className="text-[var(--text-dim)]">Open-licensed skills, role prompts and tool entries with source and license on each card. Skills are plain instruction text and run only when you start them. Items marked NEEDS cannot run yet.</span>
        {imp && <span className="text-[var(--primary)]">{imp}</span>}
      </div>
      {tab === 'agent' && ceilings.length > 0 && (
        <div className="flex flex-col gap-1 font-mono-tech text-[10px]" aria-label="Agent ceilings">
          <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">AGENT CEILINGS // R0 read . R1 change inside JARVIS . R2 write to a connected account . R3 send or publish as you . R4 money, deletion, permissions</span>
          <span className="text-[var(--text-dim)]">The highest risk and the most spend each agent may reach, checked at every action. An approval cannot lift a ceiling. Default is R4 and $0 a month, so nothing that runs today is restricted until you lower one.</span>
          {ceilings.map((c) => (
            <div key={c.id} className="flex items-center gap-2 flex-wrap border border-[rgba(var(--primary-rgb),0.2)] rounded px-2 py-1">
              <span className="min-w-[170px] text-[var(--text-main)]">{c.name}</span>
              <select className={field} aria-label={`risk ceiling for ${c.name}`} value={c.riskCeiling} onChange={(e) => editCeiling(c.id, { riskCeiling: e.target.value })}>{['R0', 'R1', 'R2', 'R3', 'R4'].map((r) => <option key={r} value={r}>{r}</option>)}</select>
              <label className="flex items-center gap-1">RUN $<input className={`${field} w-20`} type="number" min="0" step="0.01" aria-label={`run budget for ${c.name}`} value={c.runBudgetUsd} onChange={(e) => editCeiling(c.id, { runBudgetUsd: Number(e.target.value) })} /></label>
              <label className="flex items-center gap-1">MONTH $<input className={`${field} w-20`} type="number" min="0" step="0.01" aria-label={`monthly budget for ${c.name}`} value={c.monthlyBudgetUsd} onChange={(e) => editCeiling(c.id, { monthlyBudgetUsd: Number(e.target.value) })} /></label>
              <button type="button" className="hud-btn px-2.5 py-1 tracking-widest" onClick={() => void saveCeiling(c)}>SAVE</button>
            </div>
          ))}
          {ceilingMsg && <span className="text-[var(--primary)]">{ceilingMsg}</span>}
        </div>
      )}
      {tab === 'agent' && signals.length > 0 && (
        <div className="flex flex-col gap-1 font-mono-tech text-[10px]" aria-label="Agent signals">
          <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">AGENT SIGNALS // COMPUTED FROM THE RUN AND AUDIT RECORDS</span>
          {signals.map((m) => (
            <div key={m.id} className="flex items-center gap-2 flex-wrap border-b border-[rgba(var(--primary-rgb),0.15)] py-0.5">
              <span className="min-w-[170px] text-[var(--text-main)]">{m.name}</span>
              <span className="text-[var(--text-dim)]">{m.runs === 0 ? 'never ran'
                : `${m.runs} runs · ${m.done} done · ${m.failed} failed · ${m.stopped} stopped${m.running ? ` · ${m.running} running` : ''} · ${m.steps} steps${m.failurePct == null ? '' : ` · ${m.failurePct}% failed`}${m.lastRunAt ? ` · last ${String(m.lastRunAt).slice(0, 10)}` : ''}`}{m.refusals ? ` · ${m.refusals} refused` : ''}</span>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2" aria-label="Registry search and filters">
        <label className="flex flex-col gap-1 sm:col-span-2 font-mono-tech text-[11px] text-[var(--text-dim)]">SEARCH
          <input type="search" className={field} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, instructions, model or source" /></label>
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">STATUS<select className={field} value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option><option value="draft">Draft</option><option value="approved">Approved</option><option value="disabled">Disabled</option></select></label>
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">PROVIDER<select className={field} value={filterProvider} onChange={e=>setFilterProvider(e.target.value)}><option value="">All providers</option>{providers.map(p=><option key={p} value={p}>{p==='none'?'No provider listed':p}</option>)}</select></label>
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">DEPENDENCY<select className={field} value={readiness} onChange={e=>setReadiness(e.target.value)}><option value="">All dependencies</option><option value="none">None listed</option><option value="needs">Needs setup</option></select></label>
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">LICENSE<select className={field} value={license} onChange={e=>setLicense(e.target.value)}><option value="">All licenses</option>{licenses.map(l=><option key={l} value={l}>{l}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap gap-3 items-center font-mono-tech text-[11px] text-[var(--text-dim)]"><span role="status">{items.length} of {allItems.length} {tab}s shown</span><button type="button" className="hud-btn px-3 py-1" onClick={clearFilters}>CLEAR FILTERS</button><span>Filters only change this view. They never approve or activate an item.</span></div>
      {items.length === 0 ? (
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)] leading-relaxed">
          {allItems.length ? 'No matches. Change the search or clear the filters.' : `Nothing here yet. Create a ${tab} draft below; it stays inactive until you approve it.`}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {items.map((item) => (
            <div key={item.id} className="rounded-lg border border-[rgba(var(--primary-rgb),0.2)] bg-black/30 p-2.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold tracking-wider text-xs text-[var(--text-main)] truncate">{item.name}</span>
                <span
                  className={`font-mono-tech text-[9px] tracking-widest px-1.5 py-0.5 rounded border ${
                    item.status === 'approved'
                      ? 'border-[rgba(var(--primary-rgb),0.6)] text-[var(--primary)]'
                      : 'border-[var(--alert)] text-[var(--alert)]'
                  }`}
                >
                  {item.status.toUpperCase()}
                </span>
              </div>
              {item.summary && <p className="font-mono-tech text-[11px] text-[var(--text-main)] leading-snug">{item.summary}</p>}
              {item.description && (item.description.length > 200 ? (
                <details className="text-[11px] text-[var(--text-dim)] leading-snug"><summary className="cursor-pointer">{item.description.slice(0, 160)}...</summary><p className="whitespace-pre-wrap mt-1">{item.description}</p></details>
              ) : <p className="text-[11px] text-[var(--text-dim)] leading-snug">{item.description}</p>)}
              {item.needs && <p className="font-mono-tech text-[10px] text-[var(--accent)]">NEEDS {item.needs === 'mcp' ? 'MCP CLIENT' : 'AGENT RUNNER'}: approved, but cannot run yet</p>}
              {item.source && <p className="font-mono-tech text-[9px] text-[var(--text-dim)] break-all"><a href={item.source} target="_blank" rel="noopener noreferrer" className="underline">source</a> . {item.license}</p>}
              {(item.provider || item.model) && (
                <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">
                  {[item.provider, item.model].filter(Boolean).join(' / ')}
                </p>
              )}
              <div className="flex gap-3 font-mono-tech text-[10px] tracking-widest mt-0.5">
                {item.status !== 'approved' ? (
                  <button type="button" className="text-[var(--primary)]" onClick={() => { setItemStatus(item.id, 'approved'); logTerminal(`${item.kind.toUpperCase()} ${item.name.toUpperCase()} APPROVED.`, 'info'); }}>
                    APPROVE
                  </button>
                ) : (
                  <button type="button" className="text-[var(--text-dim)]" onClick={() => setItemStatus(item.id, 'disabled')}>
                    DISABLE
                  </button>
                )}
                <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => { if (window.confirm('Remove this from the registry? A draft can be created again; an approved item needs approving again.')) removeItem(item.id); }}>
                  REMOVE
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <form
        className="grid grid-cols-1 md:grid-cols-6 gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          draftItem({
            kind: tab,
            name,
            description,
            ...(withConnection ? { provider: provider.trim(), model: model.trim(), endpoint: endpoint.trim(), authRef: authRef.trim() } : {}),
          });
          logTerminal(`${tab.toUpperCase()} DRAFTED: ${name.trim().toUpperCase()}`, 'info');
          setName('');
          setDescription('');
          setProvider('');
          setModel('');
          setEndpoint('');
          setAuthRef('');
        }}
      >
        <input className={`${field} md:col-span-2`} value={name} onChange={(e) => setName(e.target.value)} placeholder={`new ${tab} name`} />
        <input className={`${field} md:col-span-3`} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="what it does" />
        <button type="submit" className="rounded-lg border border-[rgba(var(--primary-rgb),0.4)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)] py-1.5">
          DRAFT
        </button>
        {withConnection && (
          <>
            <input className={`${field} md:col-span-1`} value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="provider" />
            <input className={`${field} md:col-span-2`} value={model} onChange={(e) => setModel(e.target.value)} placeholder="model" />
            <input className={`${field} md:col-span-2`} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="endpoint" />
            <input className={`${field} md:col-span-1`} value={authRef} onChange={(e) => setAuthRef(e.target.value)} placeholder="authRef (net:openai, net:gemini...)" />
          </>
        )}
      </form>
    </div>
  );
}
