import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Agent { id: string; name: string; description: string; provider: string; status: string; source: string; maxSteps: number; maxUsd: number }
const post = async (body: Record<string, unknown>) =>
  (await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) })).json();

const TEMPLATE = `---
name: Researcher
description: Finds facts and summarizes them
provider: groq
maxSteps: 4
maxUsd: 0.05
tools: web
---
You are a careful researcher. Keep answers short, say what you are unsure about, and never invent sources.`;

export function AgentFilesPanel() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [src, setSrc] = useState(TEMPLATE);
  const [editId, setEditId] = useState<string | undefined>();
  const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/tasks', { headers: authHeaders() });
      if (r.ok) setAgents(((await r.json()) as { agents: Agent[] }).agents ?? []);
    } catch {
      /* keep */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const save = async () => {
    const j = await post({ action: 'agent_save', source: src, id: editId });
    setMsg(j.ok ? 'Saved as DRAFT. Approve it to let tasks use it.' : String(j.error ?? 'failed'));
    if (j.ok) setEditId(undefined);
    await load();
  };
  const act = async (action: string, id: string) => {
    await post({ action, id });
    await load();
  };
  const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">11 // AGENT FILES (MARKDOWN)</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">front matter + instructions . DRAFT until you approve . edits return to DRAFT</span>
      </div>
      <textarea
        className="min-h-[150px] bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 font-mono-tech text-xs text-[var(--text-main)] outline-none"
        value={src}
        maxLength={6000}
        onChange={(e) => setSrc(e.target.value)}
      />
      <div className="flex gap-2 items-center flex-wrap">
        <button className={btn} onClick={() => void save()}>{editId ? 'SAVE CHANGES' : 'SAVE AS DRAFT'}</button>
        {editId && <button className={btn} onClick={() => { setEditId(undefined); setSrc(TEMPLATE); }}>DISCARD</button>}
        {msg && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</span>}
      </div>
      {agents.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No agent files yet.</div>}
      {agents.map((a) => (
        <div key={a.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="font-mono-tech text-xs">
            <span className="text-[var(--text-main)]">{a.name}</span>
            <span className="text-[var(--text-dim)]"> . {a.provider} . {a.maxSteps} steps . ${a.maxUsd}</span>
            <div className="text-[10px] text-[var(--text-dim)]">{a.description}</div>
          </div>
          <div className="flex gap-1.5 items-center">
            <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">{a.status.toUpperCase()}</span>
            {a.status === 'approved' ? <button className={btn} onClick={() => void act('agent_unapprove', a.id)}>REVOKE</button> : <button className={btn} onClick={() => void act('agent_approve', a.id)}>APPROVE</button>}
            <button className={btn} onClick={() => { setSrc(a.source); setEditId(a.id); }}>EDIT</button>
            <button className={btn} onClick={() => void act('agent_delete', a.id)}>DELETE</button>
          </div>
        </div>
      ))}
    </div>
  );
}
