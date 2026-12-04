import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { continueAfterDecision } from '../lib/jarvis';

interface Proposal { id: string; repo: string; title: string; body: string; files: Array<{ path: string; content: string }>; hash: string; status: string; source: string; createdAt: string; result: string | null; url: string | null; branch?: string | null; review?: string | null }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

export function PullRequestPanel() {
  const [saved, setSaved] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('OFF');
  const [props, setProps] = useState<Proposal[]>([]);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ repo: '', title: '', path: '', content: '' });
  const parse = (t: string) => t.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const dirty = parse(text).join(',') !== saved.join(',');
  const refresh = async (reset = true) => {
    const { j } = await post({ action: 'gh_list' });
    if (Array.isArray(j.repos)) { setSaved(j.repos); if (reset) setText(j.repos.join('\n')); }
    setMode(String(j.mode ?? 'OFF'));
    setProps(Array.isArray(j.proposals) ? j.proposals : []);
  };
  useEffect(() => { void refresh(); }, []);
  const saveRepos = async () => { const { ok, j } = await post({ action: 'gh_repos', repos: parse(text) }); setMsg(ok ? 'Allowed repositories saved (audited).' : String(j.error ?? 'refused')); await refresh(); };
  const propose = async () => {
    const { ok, j } = await post({ action: 'gh_propose', repo: f.repo, title: f.title, body: '', files: [{ path: f.path, content: f.content }] });
    setMsg(ok ? 'Proposal created. Read it below, then approve the hash.' : String(j.error ?? 'refused'));
    if (ok) setF({ ...f, title: '', path: '', content: '' });
    await refresh(false);
  };
  const checkReview = async (p: Proposal) => {
    const { ok, j } = await post({ action: 'gh_review', id: p.id });
    setMsg(ok ? `Review state: ${String(j.review ?? 'unknown')}. JARVIS never merges; merging is your act.` : String(j.error ?? 'failed'));
    await refresh(false);
  };
  const decide = async (p: Proposal, approve: boolean) => {
    const { ok, j } = await post({ action: 'gh_decide', id: p.id, approve, hash: p.hash });
    setMsg(ok ? String(j.result ?? (approve ? 'Done.' : 'Rejected.')) : String(j.error ?? 'failed'));
    if (ok) continueAfterDecision(`the pull request "${p.title}" in ${p.repo}`, approve);
    await refresh(false);
  };
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">14 // PULL REQUESTS . {mode}</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">JARVIS only proposes . you approve the exact hash . opens a branch and a PR, never merges . no workflow files</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="font-mono-tech text-[11px] text-[var(--text-main)]">ALLOWED REPOSITORIES (owner/name, one per line, max 10)</span>
        <textarea className={`${box} h-20`} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex gap-2 items-center font-mono-tech text-xs">
          <button className={btn} disabled={!dirty} onClick={() => void saveRepos()}>SAVE</button>
          <button className={btn} disabled={!dirty} onClick={() => setText(saved.join('\n'))}>DISCARD</button>
          {dirty && <span className="text-[var(--warn,#fbbf24)]">unsaved changes</span>}
          {mode === 'OFF' && <span className="text-[var(--alert)]">NOT CONNECTED: no GitHub token on the server yet, approving sends nothing</span>}
        </div>
      </div>
      <div className="flex gap-2 flex-wrap">
        <select className={box} value={f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })}>
          <option value="">repo...</option>
          {saved.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <input className={box} placeholder="PR title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <input className={box} placeholder="file path (src/a.ts)" value={f.path} onChange={(e) => setF({ ...f, path: e.target.value })} />
        <textarea className={`${box} min-w-[240px] h-16`} placeholder="file content" value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} />
        <button className={btn} onClick={() => void propose()}>PROPOSE</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {props.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No proposals yet. JARVIS can also propose from chat.</div>}
      {props.map((p) => (
        <div key={p.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5 font-mono-tech text-xs">
          <div className="flex justify-between flex-wrap gap-2">
            <span className="text-[var(--text-main)]">{p.repo} . {p.title} . {p.files.length} file(s) . by {p.source}</span>
            <span className="text-[var(--primary)]">{p.status.toUpperCase()}</span>
          </div>
          <span className="text-[var(--text-dim)] break-all">hash {p.hash}</span>
          <button className="text-left text-[var(--primary)]" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'hide files' : 'show full files (what will be committed)'}</button>
          {open === p.id && p.files.map((x) => <pre key={x.path} className="whitespace-pre-wrap break-words bg-black/40 p-2 rounded max-h-60 overflow-auto"><b>{x.path}</b>{'\n'}{x.content}</pre>)}
          {p.status === 'pending_approval' && (
            <div className="flex gap-2">
              <button className={btn} onClick={() => void decide(p, true)}>APPROVE THIS HASH</button>
              <button className={btn} onClick={() => void decide(p, false)}>REJECT</button>
            </div>
          )}
          {p.branch && <span className="text-[var(--text-dim)] break-all">branch {p.branch}</span>}
          {p.review && <span className="text-[var(--accent)]">review: {p.review}</span>}
          {p.status === 'done' && p.url && (
            <div className="flex gap-2">
              <button className={btn} onClick={() => void checkReview(p)}>CHECK REVIEW STATE</button>
            </div>
          )}
          {p.result && <span className="text-[var(--text-dim)]">{p.result}</span>}
          {p.url && <a className="text-[var(--primary)] underline break-all" href={p.url} target="_blank" rel="noreferrer">{p.url}</a>}
        </div>
      ))}
    </div>
  );
}
