import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Goal {
  id: string;
  title: string;
  why: string;
  status: string;
  metric: { name?: string; unit?: string; target?: number | null; current?: number | null } | null;
  progress: number | null;
  cadenceDays: number;
  dueAt: string | null;
  lastReviewAt: string | null;
  nextReviewAt: string | null;
  reviewDue: boolean;
  reviews: Array<{ at: string; note: string; progress: number | null }>;
  tasks: Array<{ id: string; goal: string; status: string }>;
  promises: Array<{ id: string; text: string; status: string }>;
}

async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString() : '—');

export function GoalsPanel() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ title: '', why: '', measure: '', unit: '', target: '', current: '', cadenceDays: '7' });
  const [open, setOpen] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [link, setLink] = useState({ kind: 'task', ref: '' });

  const refresh = async () => {
    const { j } = await post({ action: 'goal_list' });
    setGoals(Array.isArray(j.goals) ? j.goals : []);
  };
  useEffect(() => { void refresh(); }, []);

  const add = async () => {
    const { ok, j } = await post({
      action: 'goal_add',
      title: f.title,
      why: f.why,
      cadenceDays: Number(f.cadenceDays) || 7,
      metric: f.measure ? { name: f.measure, unit: f.unit, target: f.target === '' ? null : Number(f.target), current: f.current === '' ? 0 : Number(f.current) } : null,
    });
    setMsg(ok ? 'Goal recorded. A goal with no measure shows progress as unknown, never a made-up number.' : String(j.error ?? 'refused'));
    if (ok) setF({ title: '', why: '', measure: '', unit: '', target: '', current: '', cadenceDays: '7' });
    await refresh();
  };
  const saveProgress = async (g: Goal) => {
    const { ok, j } = await post({ action: 'goal_progress', id: g.id, current: Number(progress[g.id] ?? ''), note: note[g.id] ?? '' });
    setMsg(ok ? `Progress saved: ${String(j.current)}${g.metric?.unit ? ' ' + g.metric.unit : ''}.` : String(j.error ?? 'refused'));
    await refresh();
  };
  const saveReview = async (g: Goal) => {
    const { ok, j } = await post({ action: 'goal_review', id: g.id, note: note[g.id] ?? '' });
    setMsg(ok ? `Review recorded. Next one due ${day(String(j.nextReviewAt ?? ''))}.` : String(j.error ?? 'refused'));
    await refresh();
  };
  const setStatus = async (g: Goal, status: string) => {
    const { ok, j } = await post({ action: 'goal_status', id: g.id, status });
    setMsg(ok ? `Goal is now ${status}.` : String(j.error ?? 'refused'));
    await refresh();
  };
  const linkRow = async (g: Goal) => {
    const { ok, j } = await post({ action: 'goal_link', id: g.id, kind: link.kind, ref: link.ref.trim() });
    setMsg(ok ? 'Linked. The task or promise now shows under this goal.' : String(j.error ?? 'refused'));
    await refresh();
  };

  const due = goals.filter((g) => g.reviewDue).length;

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">GOALS . {goals.length}{due ? ` . ${due} REVIEW DUE` : ''}</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">A measure you set . a review you write . the tasks and promises under it . JARVIS never marks a goal done for you</span>
      </div>

      <div className="flex flex-wrap gap-2 items-center font-mono-tech text-xs">
        <input className={`${box} min-w-[200px]`} placeholder="the goal" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <input className={`${box} min-w-[200px]`} placeholder="why it matters (optional)" value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} />
        <input className={`${box} w-32`} placeholder="measure (optional)" value={f.measure} onChange={(e) => setF({ ...f, measure: e.target.value })} />
        <input className={`${box} w-20`} placeholder="unit" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        <input className={`${box} w-20`} placeholder="target" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} />
        <input className={`${box} w-20`} placeholder="now" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <label className="text-[var(--text-dim)]">review every <input className={`${box} w-14`} value={f.cadenceDays} onChange={(e) => setF({ ...f, cadenceDays: e.target.value })} /> days</label>
        <button className={btn} onClick={() => void add()}>ADD GOAL</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {goals.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No goals yet. Add one above, or ask JARVIS in chat.</div>}

      {goals.map((g) => (
        <div key={g.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex flex-col gap-1.5 font-mono-tech text-xs">
          <div className="flex justify-between flex-wrap gap-2">
            <span className="text-[var(--text-main)]">{g.title}</span>
            <span className="text-[var(--primary)]">{g.status.toUpperCase()}{g.reviewDue ? ' . REVIEW DUE' : ''}</span>
          </div>
          {g.why && <span className="text-[var(--text-dim)]">{g.why}</span>}
          <div className="flex flex-wrap gap-3 text-[var(--text-dim)]">
            <span>{g.metric?.name ? `${g.metric.name}: ${g.metric.current ?? 0}${g.metric.unit ? ' ' + g.metric.unit : ''} of ${g.metric.target ?? '—'} (${g.progress === null ? 'unknown' : g.progress + '%'})` : 'no measure: progress is unknown, not zero'}</span>
            <span>next review {day(g.nextReviewAt)}</span>
            <span>{g.tasks.length} task(s), {g.promises.length} promise(s)</span>
          </div>
          {g.progress !== null && (
            <div className="h-1.5 rounded bg-black/40 overflow-hidden" role="progressbar" aria-valuenow={g.progress} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-[var(--primary)]" style={{ width: `${g.progress}%` }} />
            </div>
          )}
          <button className="text-left text-[var(--primary)]" onClick={() => setOpen(open === g.id ? null : g.id)}>{open === g.id ? 'hide' : 'review, progress and links'}</button>
          {open === g.id && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2 items-center">
                <input className={`${box} w-24`} placeholder="new number" value={progress[g.id] ?? ''} onChange={(e) => setProgress({ ...progress, [g.id]: e.target.value })} />
                <button className={btn} disabled={!g.metric?.name} onClick={() => void saveProgress(g)}>SAVE PROGRESS</button>
                {!g.metric?.name && <span className="text-[var(--text-dim)]">add a measure to count progress</span>}
              </div>
              <textarea className={`${box} h-16`} placeholder="your review: what changed, what is next (needed to record a review)" value={note[g.id] ?? ''} onChange={(e) => setNote({ ...note, [g.id]: e.target.value })} />
              <div className="flex flex-wrap gap-2">
                <button className={btn} onClick={() => void saveReview(g)}>RECORD REVIEW</button>
                {g.status === 'active' ? <button className={btn} onClick={() => void setStatus(g, 'paused')}>PAUSE</button> : <button className={btn} onClick={() => void setStatus(g, 'active')}>RESUME</button>}
                {g.status !== 'done' && <button className={btn} onClick={() => void setStatus(g, 'done')}>MARK DONE</button>}
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <select className={box} value={link.kind} onChange={(e) => setLink({ ...link, kind: e.target.value })}>
                  <option value="task">task</option>
                  <option value="promise">promise</option>
                </select>
                <input className={`${box} w-48`} placeholder="its id" value={link.ref} onChange={(e) => setLink({ ...link, ref: e.target.value })} />
                <button className={btn} onClick={() => void linkRow(g)}>LINK</button>
              </div>
              {g.tasks.map((t) => <span key={t.id} className="text-[var(--text-dim)]">task {t.id} . {t.status} . {String(t.goal).slice(0, 80)}</span>)}
              {g.promises.map((p) => <span key={p.id} className="text-[var(--text-dim)]">promise {p.id} . {p.status} . {String(p.text).slice(0, 80)}</span>)}
              {g.reviews.length > 0 && (
                <div className="flex flex-col gap-1">
                  {g.reviews.slice().reverse().map((r) => <span key={r.at} className="text-[var(--text-dim)]">review {day(r.at)} . {r.note}</span>)}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
