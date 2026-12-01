import { useSyncExternalStore } from 'react';
import { dueState, listProjects, projectBriefing, subscribeProjects, switchProject, type Project } from '../lib/projects';

const day = (iso: string): string => (iso ? iso.slice(0, 10) : 'no chat yet');

function Card({ p, onOpen }: { p: Project; onOpen: (p: Project) => void }) {
  const b = projectBriefing(p);
  const doing = (p.plan ?? []).find((x) => x.status === 'doing');
  const next = doing ?? b.next[0];
  const late = (p.plan ?? []).filter((x) => x.status !== 'done' && dueState(x.due) === 'overdue').length;
  return (
    <button type="button" onClick={() => onOpen(p)} className="text-left border border-[rgba(var(--primary-rgb),0.25)] hover:border-[var(--primary)] rounded-lg p-2 flex flex-col gap-0.5 font-mono-tech text-[10px] min-w-0">
      <span className="flex items-center justify-between gap-2"><b className="text-[var(--text-main)] truncate">{p.name}</b>{b.total > 0 && <span className="text-[var(--primary)] shrink-0">{b.done}/{b.total}</span>}</span>
      <span className="text-[var(--text-dim)] break-words">{p.statusNote ? p.statusNote.slice(0, 90) : 'where it stands: not written yet'}</span>
      <span className="text-[var(--text-main)] break-words">{next ? `${doing ? 'doing' : 'next'}: ${next.title.slice(0, 70)}` : b.total ? 'every step is done' : 'no plan yet'}</span>
      <span className="text-[var(--text-dim)]">last chat {day(b.lastActivity)}{late ? <b className="text-[var(--danger)]"> . {late} overdue</b> : ''}{b.draftWaiting ? <b className="text-[var(--alert)]"> . plan draft waiting</b> : ''}</span>
    </button>
  );
}

/** One card per active project: where it stands, the step in progress, last activity. Computed from stored data only. */
export function ProjectsDashboard({ compact = false }: { compact?: boolean }) {
  const projects = useSyncExternalStore(subscribeProjects, listProjects);
  const active = projects.filter((p) => (p.status ?? 'active') === 'active');
  if (active.length === 0) return compact ? <div className="font-mono-tech text-[10px] text-[var(--text-dim)] p-1">No active projects yet.</div> : null;
  const open = (p: Project) => { switchProject(p.id, false); window.location.hash = 'work/projects'; };
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`} data-projects-dashboard>
      {active.map((p) => <Card key={p.id} p={p} onOpen={open} />)}
    </div>
  );
}
