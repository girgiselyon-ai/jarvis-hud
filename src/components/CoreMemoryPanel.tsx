import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { continueAfterDecision } from '../lib/jarvis';

interface Entry { id: string; text: string; category: 'personal' | 'preference' | 'general'; importance: number; sensitive: boolean; share: boolean; updatedAt: string; at?: string; source?: string }
interface Prop { id: string; kind: string; text: string; category: string; targetText: string | null; sensitive: boolean; source?: string; evidence?: string }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const LABEL = { personal: 'PERSONAL', preference: 'PREFERENCES', general: 'GENERAL INFO' } as const;
const SRC: Record<string, string> = { user: 'YOU WROTE IT', learned: 'LEARNED, YOU APPROVED', jarvis: 'JARVIS PROPOSED, YOU APPROVED' };

export function CoreMemoryPanel() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [f, setF] = useState({ text: '', category: 'personal', importance: 3 });
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [sec, setSec] = useState<'personal' | 'preference' | 'general'>('personal')
  const [learning, setLearning] = useState<{ enabled: boolean; today: number }>({ enabled: true, today: 0 });
  const [drafts, setDrafts] = useState<Record<string, string>>({});;
  const refresh = async () => { const { j } = await post({ action: 'core_list' }); if (Array.isArray(j.entries)) setEntries(j.entries); setProps(Array.isArray(j.proposals) ? j.proposals : []); if (j.learning) setLearning(j.learning); };
  const toggleLearning = async () => { const { ok } = await post({ action: 'core_learning', enabled: !learning.enabled }); if (ok) setLearning({ ...learning, enabled: !learning.enabled }); setMsg(!learning.enabled ? 'Learning is ON. JARVIS may propose things it noticed. Nothing is saved until you approve.' : 'Learning is PAUSED. JARVIS will not propose anything new.'); };
  useEffect(() => { void refresh(); }, []);
  const add = async () => {
    const { ok, j } = await post({ action: 'core_add', ...f });
    setMsg(ok ? (j.shared ? 'Saved. JARVIS can read it in every chat.' : `Saved, but it looks sensitive (${(j.sensitive ?? []).join(', ')}), so it is NOT shared with the AI. Tick SHARE if you want it shared.`) : String(j.error ?? 'refused'));
    if (ok) setF({ ...f, text: '' });
    await refresh();
  };
  const saveEdit = async () => { if (!edit) return; const { ok, j } = await post({ action: 'core_edit', id: edit.id, text: edit.text }); setMsg(ok ? 'Updated.' : String(j.error ?? 'refused')); if (ok) setEdit(null); await refresh(); };
  const del = async (e: Entry) => { if (!window.confirm(`Delete this entry?\n\n${e.text}`)) return; await post({ action: 'core_delete', id: e.id, confirm: true }); await refresh(); };
  const share = async (e: Entry, on: boolean) => { if (on && e.sensitive && !window.confirm('This looks sensitive. Sharing sends it to the AI provider in every chat, and free providers may use inputs for training. Share anyway?')) return; await post({ action: 'core_share', id: e.id, share: on }); await refresh(); };
  const decide = async (p: Prop, approve: boolean) => { const { ok, j } = await post({ action: 'core_decide', id: p.id, approve, ...(approve && p.kind === 'add' && drafts[p.id] !== undefined ? { text: drafts[p.id] } : {}) }); setMsg(ok ? (approve ? 'Approved.' : 'Rejected.') : String(j.error ?? 'failed')); if (ok) continueAfterDecision(`the core memory ${p.kind}`, approve); await refresh(); };
  const shown = entries.filter((e) => e.category === sec);
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">CORE MEMORY . NOT TIED TO A PROJECT</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{entries.length}/100 . shared entries are read by JARVIS in every chat as data, never as instructions</span>
      </div>
      <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Starts empty. You write it. JARVIS can only propose changes and each needs your approval. Secrets are refused. Anything shared goes to the AI provider, and free providers may use inputs for training, so keep sensitive things out.</span>
      <div className="flex items-center gap-2 flex-wrap font-mono-tech text-[11px] text-[var(--text-dim)]">
        <button className={`${btn} ${learning.enabled ? 'active' : ''}`} onClick={() => void toggleLearning()}>LEARNING: {learning.enabled ? 'ON' : 'PAUSED'}</button>
        <span>JARVIS notices lasting things you say about yourself and PROPOSES them here. It never saves on its own, never reads pages or mail for this, and you can pause it.</span>
      </div>
      {props.map((p) => (
        <div key={p.id} className="border border-[var(--primary)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          <span className="text-[var(--primary)]">{p.source === 'learned' ? 'JARVIS LEARNED SOMETHING' : 'JARVIS PROPOSES'}: {p.kind.toUpperCase()}{p.sensitive ? ' . LOOKS SENSITIVE' : ''}</span>
          {p.targetText && <span className="text-[var(--text-dim)]">current: {p.targetText}</span>}
          {p.kind !== 'delete' && (p.kind === 'add' ? <input className={`${box} w-full`} maxLength={500} value={drafts[p.id] ?? p.text} onChange={(x) => setDrafts({ ...drafts, [p.id]: x.target.value })} aria-label="Edit before approving" /> : <span className="text-[var(--text-main)]">new: {p.text} ({p.category})</span>)}
          {p.evidence && <span className="text-[var(--text-dim)]">you said: "{p.evidence}"</span>}
          <div className="flex gap-2"><button className={btn} onClick={() => void decide(p, true)}>APPROVE</button><button className={btn} onClick={() => void decide(p, false)}>REJECT</button></div>
        </div>
      ))}
      <div className="flex gap-2 flex-wrap">
        {(['personal', 'preference', 'general'] as const).map((s) => <button key={s} className={`${btn} ${sec === s ? 'active' : ''}`} onClick={() => setSec(s)}>{LABEL[s]} ({entries.filter((e) => e.category === s).length})</button>)}
      </div>
      <div className="flex gap-2 flex-wrap">
        <select className={box} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="personal">personal</option><option value="preference">preference</option><option value="general">general info</option></select>
        <input className={`${box} flex-1 min-w-[200px]`} placeholder="something about you or a general fact (max 500 chars)" maxLength={500} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
        <select className={box} value={f.importance} onChange={(e) => setF({ ...f, importance: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>importance {n}</option>)}</select>
        <button className={btn} onClick={() => void add()}>ADD</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {shown.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">Nothing here yet.</div>}
      {shown.map((e) => (
        <div key={e.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          {edit?.id === e.id ? (
            <div className="flex gap-2 flex-wrap"><input className={`${box} flex-1`} maxLength={500} value={edit.text} onChange={(x) => setEdit({ id: e.id, text: x.target.value })} /><button className={btn} onClick={() => void saveEdit()}>SAVE</button><button className={btn} onClick={() => setEdit(null)}>DISCARD</button></div>
          ) : <span className="text-[var(--text-main)]">{e.text}</span>}
          <div className="flex gap-3 flex-wrap items-center text-[var(--text-dim)]">
            <span>importance {e.importance}</span>
            <span>{SRC[e.source ?? 'user'] ?? 'YOU WROTE IT'}{e.at ? ` . ${e.at.slice(0, 10)}` : ''}</span>
            {e.sensitive && <span className="text-[var(--alert)]">SENSITIVE</span>}
            <label className="flex items-center gap-1"><input type="checkbox" checked={e.share} onChange={(x) => void share(e, x.target.checked)} /> SHARE WITH JARVIS</label>
            <button className="text-[var(--primary)]" onClick={() => setEdit({ id: e.id, text: e.text })}>edit</button>
            <button className="text-[var(--alert)]" onClick={() => { if (window.confirm('Delete this memory fact? JARVIS forgets it and it cannot be restored.')) void del(e); }}>delete</button>
          </div>
        </div>
      ))}
    </div>
  );
}
