import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { continueAfterDecision } from '../lib/jarvis';

interface Entry { id: string; text: string; category: 'personal' | 'preference' | 'general'; importance: number; sensitive: boolean; share: boolean; updatedAt: string; at?: string; source?: string; kind?: string; trust?: string }
interface Conflict { withId: string; text: string; why: string; trust?: string }
interface Prop { id: string; kind: string; text: string; category: string; targetText: string | null; sensitive: boolean; source?: string; evidence?: string; conflicts?: Conflict[] }
interface PFact { id: string; text: string; kind: string; evidence?: string; at?: string }
interface PProp { id: string; text: string; kind: string; evidence?: string; createdAt?: string }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const LABEL = { personal: 'PERSONAL', preference: 'PREFERENCES', general: 'GENERAL INFO' } as const;
const SRC: Record<string, string> = { user: 'YOU WROTE IT', learned: 'LEARNED, YOU APPROVED', jarvis: 'JARVIS PROPOSED, YOU APPROVED' };
// What the entry is, and where it came from. Only your own words can ever be read as an instruction.
const KIND: Record<string, string> = { fact: 'FACT', preference: 'PREFERENCE', instruction: 'INSTRUCTION', observation: 'OBSERVATION', inference: 'JARVIS GUESSED' };
const TRUST: Record<string, string> = { user: 'YOUR OWN WORDS', system: 'JARVIS DERIVED', untrusted: 'OUTSIDE SOURCE, DATA ONLY' };

export function CoreMemoryPanel() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [f, setF] = useState({ text: '', category: 'personal', importance: 3 });
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [sec, setSec] = useState<'personal' | 'preference' | 'general'>('personal')
  const [learning, setLearning] = useState<{ enabled: boolean; today: number }>({ enabled: true, today: 0 });
  const [drafts, setDrafts] = useState<Record<string, string>>({});;
  const [pfacts, setPfacts] = useState<PFact[]>([]);
  const [pprops, setPprops] = useState<PProp[]>([]);
  const [pevents, setPevents] = useState(0);
  const [pmsg, setPmsg] = useState('');
  const [pdrafts, setPdrafts] = useState<Record<string, string>>({});
  const [distilling, setDistilling] = useState(false);
  const [q, setQ] = useState('');
  const [next, setNext] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [more, setMoreBusy] = useState(false);
  // Memory is never capped: the list loads one page at a time, with a search and a category filter,
  // so a thousand entries stay as fast as ten.
  const list = async (opts: { cursor?: string; append?: boolean; category?: string; query?: string } = {}) => {
    const { j } = await post({ action: 'core_list', q: opts.query ?? q, category: opts.category ?? sec, limit: 50, ...(opts.cursor ? { cursor: opts.cursor } : {}) });
    const rows = (Array.isArray(j.entries) ? j.entries : []) as Entry[];
    setEntries((prev) => (opts.append ? [...prev, ...rows] : rows));
    setNext(typeof j.nextCursor === 'string' ? j.nextCursor : null);
    setTotal(Number(j.total) || rows.length);
    if (!opts.append) { setProps(Array.isArray(j.proposals) ? j.proposals : []); if (j.learning) setLearning(j.learning); }
  };
  const morePage = async () => { if (!next || more) return; setMoreBusy(true); await list({ cursor: next, append: true }); setMoreBusy(false); };
  const refresh = async () => { await list(); const { j: pj } = await post({ action: 'profile_list' }); if (Array.isArray(pj.facts)) setPfacts(pj.facts); setPprops(Array.isArray(pj.proposals) ? pj.proposals : []); setPevents(Number(pj.events) || 0); };
  const distill = async () => { setDistilling(true); const { ok, j } = await post({ action: 'profile_distill' }); setPmsg(ok ? (j.proposed > 0 ? `${j.proposed} proposal(s) from ${j.events} recorded decisions. Nothing is saved until you approve.` : String(j.note ?? 'nothing lasting to propose')) : String(j.error ?? 'refused')); setDistilling(false); await refresh(); };
  const pdecide = async (p: PProp, approve: boolean) => { const { ok, j } = await post({ action: 'profile_decide', id: p.id, approve, ...(approve && pdrafts[p.id] !== undefined ? { text: pdrafts[p.id] } : {}) }); setPmsg(ok ? (approve ? 'Approved. JARVIS reads it in every chat as data.' : 'Rejected.') : String(j.error ?? 'failed')); if (ok) continueAfterDecision('the profile proposal', approve); await refresh(); };
  const pdel = async (x: PFact) => { if (!window.confirm(`Delete this profile fact?\n\n${x.text}`)) return; await post({ action: 'profile_delete', id: x.id, confirm: true }); await refresh(); };
  const toggleLearning = async () => { const { ok } = await post({ action: 'core_learning', enabled: !learning.enabled }); if (ok) setLearning({ ...learning, enabled: !learning.enabled }); setMsg(!learning.enabled ? 'Learning is ON. JARVIS may propose things it noticed. Nothing is saved until you approve.' : 'Learning is PAUSED. JARVIS will not propose anything new.'); };
  useEffect(() => { void refresh(); }, []);
  const add = async () => {
    const { ok, j } = await post({ action: 'core_add', ...f });
    const tension = Array.isArray(j.conflicts) && j.conflicts.length ? ` It is in tension with ${j.conflicts.length} existing ${j.conflicts.length === 1 ? 'entry' : 'entries'}: ${(j.conflicts as Conflict[]).map((c) => `"${c.text}" (${c.why})`).join('; ')}.` : '';
    setMsg(ok ? `${j.shared ? 'Saved. JARVIS can read it in every chat.' : `Saved, but it looks sensitive (${(j.sensitive ?? []).join(', ')}), so it is NOT shared with the AI. Tick SHARE if you want it shared.`}${tension}` : String(j.error ?? 'refused'));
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
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{q ? `${entries.length} of ${total} matching` : `${total} ${total === 1 ? 'entry' : 'entries'}`} . no limit on how many you keep . shared entries are read by JARVIS in every chat as data, never as instructions</span>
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
          {(p.conflicts ?? []).map((c) => <span key={c.withId + c.why} className="text-[var(--alert)]">IN TENSION WITH "{c.text}": {c.why}</span>)}
          <div className="flex gap-2"><button className={btn} onClick={() => void decide(p, true)}>APPROVE</button><button className={btn} onClick={() => void decide(p, false)}>REJECT</button></div>
        </div>
      ))}
      <div className="flex gap-2 flex-wrap">
        {(['personal', 'preference', 'general'] as const).map((s) => <button key={s} className={`${btn} ${sec === s ? 'active' : ''}`} onClick={() => { setSec(s); void list({ category: s, query: q }); }}>{LABEL[s]}</button>)}
        <input className={`${box} flex-1 min-w-[160px]`} placeholder="search your memory" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void list({ query: q }); }} aria-label="Search memory" />
        <button className={btn} onClick={() => void list({ query: q })}>SEARCH</button>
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
            <span className={e.trust === 'untrusted' ? 'text-[var(--alert)]' : undefined}>{KIND[e.kind ?? 'fact'] ?? 'FACT'} . {TRUST[e.trust ?? 'user'] ?? 'YOUR OWN WORDS'}</span>
            <span>{SRC[e.source ?? 'user'] ?? 'YOU WROTE IT'}{e.at ? ` . ${e.at.slice(0, 10)}` : ''}</span>
            {e.sensitive && <span className="text-[var(--alert)]">SENSITIVE</span>}
            <label className="flex items-center gap-1"><input type="checkbox" checked={e.share} onChange={(x) => void share(e, x.target.checked)} /> SHARE WITH JARVIS</label>
            <button className="text-[var(--primary)]" onClick={() => setEdit({ id: e.id, text: e.text })}>edit</button>
            <button className="text-[var(--alert)]" onClick={() => { if (window.confirm('Delete this memory fact? JARVIS forgets it and it cannot be restored.')) void del(e); }}>delete</button>
          </div>
        </div>
      ))}
      {next && <button className={btn} disabled={more} onClick={() => void morePage()}>{more ? 'LOADING...' : 'LOAD MORE'}</button>}
      <div className="panel-header pt-2 pb-1 flex items-center justify-between flex-wrap gap-2 border-t border-[rgba(var(--primary-rgb),0.2)]">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">PROFILE . LEARNED FROM YOUR DECISIONS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{pfacts.length} {pfacts.length === 1 ? 'fact' : 'facts'} . {pevents} decisions recorded</span>
      </div>
      <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Every approval, edit and rejection you make is recorded as a decision event. DISTILL asks a brain for the lasting patterns in them, and each pattern lands here as a proposal: you approve, edit or reject it. Nothing is ever saved on its own. Approved facts are read by JARVIS in every chat as data, never as instructions.</span>
      <div className="flex gap-2 items-center flex-wrap">
        <button className={btn} disabled={distilling} onClick={() => void distill()}>{distilling ? 'DISTILLING...' : 'DISTILL FROM YOUR DECISIONS'}</button>
        {pmsg && <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">{pmsg}</span>}
      </div>
      {pprops.map((p) => (
        <div key={p.id} className="border border-[var(--primary)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          <span className="text-[var(--primary)]">LEARNED PATTERN ({p.kind.toUpperCase()}):</span>
          <input className={`${box} w-full`} maxLength={300} value={pdrafts[p.id] ?? p.text} onChange={(x) => setPdrafts({ ...pdrafts, [p.id]: x.target.value })} aria-label="Edit before approving" />
          {p.evidence && <span className="text-[var(--text-dim)]">{p.evidence}</span>}
          <div className="flex gap-2"><button className={btn} onClick={() => void pdecide(p, true)}>APPROVE</button><button className={btn} onClick={() => void pdecide(p, false)}>REJECT</button></div>
        </div>
      ))}
      {pfacts.length === 0 && pprops.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No profile facts yet. They appear after you distill your recorded decisions.</div>}
      {pfacts.map((x) => (
        <div key={x.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          <span className="text-[var(--text-main)]">[{x.kind}] {x.text}</span>
          <div className="flex gap-3 flex-wrap items-center text-[var(--text-dim)]">
            <span>{x.evidence || 'learned from your decisions'}{x.at ? ` . ${x.at.slice(0, 10)}` : ''}</span>
            <button className="text-[var(--alert)]" onClick={() => void pdel(x)}>delete</button>
          </div>
        </div>
      ))}
    </div>
  );
}
