import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Routine { id: string; name: string; goal: string; enabled: boolean; schedule: { type: string; everyMin?: number; at?: string; day?: string }; nextRunAt: string | null; lastRunAt: string | null }
interface Quiet { enabled: boolean; start: string; end: string }
const post = async (body: Record<string, unknown>) =>
  (await fetch('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) })).json();
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const when = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }) : 'never');
const describe = (s: Routine['schedule']) => (s.type === 'interval' ? `every ${s.everyMin} min` : s.type === 'daily' ? `daily at ${s.at}` : `${s.day} at ${s.at}`);

export function RoutinesPanel() {
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [saved, setSaved] = useState<Quiet>({ enabled: false, start: '23:00', end: '07:00' });
  const [q, setQ] = useState<Quiet>(saved);
  const [tz, setTz] = useState('Africa/Cairo');
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [type, setType] = useState('daily');
  const [every, setEvery] = useState('60');
  const [at, setAt] = useState('08:30');
  const [day, setDay] = useState('fri');
  const [msg, setMsg] = useState('');
  const [dgSaved, setDgSaved] = useState({ enabled: false, at: '07:30' });
  const [dg, setDg] = useState(dgSaved);
  const [digests, setDigests] = useState<Array<{ day: string; text: string }>>([]);
  const dgDirty = dg.enabled !== dgSaved.enabled || dg.at !== dgSaved.at;
  const dirty = q.enabled !== saved.enabled || q.start !== saved.start || q.end !== saved.end;

  const load = useCallback(async (resetQ = true) => {
    try {
      const r = await fetch('/api/tasks', { headers: authHeaders() });
      if (!r.ok) return;
      const j = (await r.json()) as { routines: Routine[]; quiet: Quiet; tz: string; digest?: { enabled: boolean; at: string }; digests?: Array<{ day: string; text: string }> };
      if (j.digest) { setDgSaved(j.digest); if (resetQ) setDg(j.digest); }
      setDigests(j.digests ?? []);
      setRoutines(j.routines ?? []);
      setTz(j.tz);
      setSaved(j.quiet);
      if (resetQ) setQ(j.quiet);
    } catch {
      /* keep */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // While the HUD is open, ask the server once a minute to start whatever is due.
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        await post({ action: 'routines_due' });
        await load(false);
      } catch {
        /* ignore */
      }
    }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const add = async () => {
    const schedule = type === 'interval' ? { type, everyMin: Number(every) } : type === 'daily' ? { type, at } : { type, at, day };
    const j = await post({ action: 'routine_save', name, goal, schedule });
    setMsg(j.ok ? 'Routine added.' : String(j.error ?? 'failed'));
    if (j.ok) {
      setName('');
      setGoal('');
    }
    await load(false);
  };
  const act = async (action: string, id: string) => {
    await post({ action, id });
    await load(false);
  };
  const saveQ = async () => {
    const j = await post({ action: 'quiet_save', ...q });
    setMsg(j.ok ? 'Quiet hours saved.' : String(j.error ?? 'failed'));
    await load();
  };
  const saveDg = async () => {
    const j = await post({ action: 'digest_save', ...dg });
    setMsg(j.ok ? 'Morning summary saved.' : String(j.error ?? 'failed'));
    await load();
  };
  const field = 'min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
  const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">12 // ROUTINES . QUIET HOURS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">times in {tz} . routines start while the HUD is open</span>
      </div>
      <div className="flex gap-2 items-center flex-wrap font-mono-tech text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={q.enabled} onChange={(e) => setQ({ ...q, enabled: e.target.checked })} /> QUIET HOURS
        </label>
        <input className={field} type="time" value={q.start} onChange={(e) => setQ({ ...q, start: e.target.value })} />
        <span>to</span>
        <input className={field} type="time" value={q.end} onChange={(e) => setQ({ ...q, end: e.target.value })} />
        <button className={btn} disabled={!dirty} onClick={() => void saveQ()}>SAVE</button>
        <button className={btn} disabled={!dirty} onClick={() => setQ(saved)}>DISCARD</button>
        {dirty && <span className="text-[var(--warn,#fbbf24)]">unsaved changes</span>}
        <span className="text-[var(--text-dim)]">repeating routines wait until quiet hours end; a routine set for an exact time still runs</span>
      </div>
      <div className="flex gap-2 items-center flex-wrap font-mono-tech text-xs">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={dg.enabled} onChange={(e) => setDg({ ...dg, enabled: e.target.checked })} /> MORNING SUMMARY
        </label>
        <input className={field} type="time" value={dg.at} onChange={(e) => setDg({ ...dg, at: e.target.value })} />
        <button className={btn} disabled={!dgDirty} onClick={() => void saveDg()}>SAVE</button>
        <button className={btn} disabled={!dgDirty} onClick={() => setDg(dgSaved)}>DISCARD</button>
        {dgDirty && <span className="text-[var(--warn,#fbbf24)]">unsaved changes</span>}
        <span className="text-[var(--text-dim)]">one plain-text summary a day of what ran in the last 24 hours (tasks, jobs, routines, problems). No model call, nothing leaves the store.</span>
      </div>
      {digests[0] && (
        <div className="font-mono-tech text-[11px] text-[var(--text-main)] whitespace-pre-wrap border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5">
          <b className="text-[var(--primary)]">SUMMARY {digests[0].day}</b>{'\n'}{digests[0].text}
        </div>
      )}
      <div className="flex gap-2 flex-wrap items-center">
        <input className={`${field} w-40`} placeholder="Name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <input className={`${field} flex-1 min-w-[180px]`} placeholder="What should JARVIS do?" value={goal} maxLength={500} onChange={(e) => setGoal(e.target.value)} />
        <select className={field} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="daily">daily</option>
          <option value="weekly">weekly</option>
          <option value="interval">every N min</option>
        </select>
        {type === 'interval' ? <input className={`${field} w-20`} type="number" min={15} value={every} onChange={(e) => setEvery(e.target.value)} /> : <input className={field} type="time" value={at} onChange={(e) => setAt(e.target.value)} />}
        {type === 'weekly' && (
          <select className={field} value={day} onChange={(e) => setDay(e.target.value)}>
            {DAYS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        <button className={btn} onClick={() => void add()}>ADD</button>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {routines.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No routines yet.</div>}
      {routines.map((r) => (
        <div key={r.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="font-mono-tech text-xs">
            <span className="text-[var(--text-main)]">{r.name}</span> <span className="text-[var(--text-dim)]">. {describe(r.schedule)} . {r.goal}</span>
            <div className="text-[10px] text-[var(--text-dim)]">next {r.enabled ? when(r.nextRunAt, tz) : 'paused'} . last {when(r.lastRunAt, tz)}</div>
          </div>
          <div className="flex gap-1.5">
            <button className={btn} onClick={() => void act(r.enabled ? 'routine_disable' : 'routine_enable', r.id)}>{r.enabled ? 'PAUSE' : 'ENABLE'}</button>
            <button className={btn} onClick={() => { if (window.confirm('Delete this routine? Its past runs stay in ACTIVITY.')) void act('routine_delete', r.id); }}>DELETE</button>
          </div>
        </div>
      ))}
    </div>
  );
}
