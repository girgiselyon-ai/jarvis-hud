import { useEffect, useState } from 'react';
import { updateProject, type Project, type ProjectStatus } from '../lib/projects';

const STATUSES: ProjectStatus[] = ['active', 'paused', 'archived'];
const field =
  'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';

export function ProjectDetails({ project, always = false }: { project: Project; always?: boolean }) {
  const [open, setOpen] = useState(always);
  const [note, setNote] = useState('');
  const [ctx, setCtx] = useState('');
  const [stack, setStack] = useState('');
  const [goals, setGoals] = useState('');

  useEffect(() => {
    setNote(project.note);
    setCtx(project.contextSummary ?? '');
    setStack((project.techStack ?? []).join(', '));
    setGoals((project.goals ?? []).join('\n'));
  }, [project.id, project.note, project.contextSummary, project.techStack, project.goals]);

  const status = project.status ?? 'active';
  return (
    <div className="flex flex-col gap-1.5 font-mono-tech text-[10px] tracking-widest">
      <div className="flex items-center justify-between">
        {always ? <span className="text-[var(--primary)]">DETAILS // {project.name.toUpperCase()}</span> : (
          <button type="button" className="text-[var(--primary)]" onClick={() => setOpen((v) => !v)}>
            {open ? 'HIDE DETAILS' : 'PROJECT DETAILS'} // {project.name.toUpperCase()}
          </button>
        )}
        <span className={status === 'active' ? 'text-[var(--primary)]' : 'text-[var(--alert)]'}>{status.toUpperCase()}</span>
      </div>
      {open && (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-1">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => updateProject(project.id, { status: s })}
                className={`flex-1 rounded-lg border py-0.5 ${status === s ? 'border-[rgba(var(--primary-rgb),0.7)] text-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'}`}
              >
                {s.toUpperCase()}
              </button>
            ))}
          </div>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="description" />
          <textarea className={field} rows={2} value={ctx} onChange={(e) => setCtx(e.target.value)} placeholder="context summary: what it is and where it stands" />
          <input className={field} value={stack} onChange={(e) => setStack(e.target.value)} placeholder="tech stack, comma separated" />
          <textarea className={field} rows={2} value={goals} onChange={(e) => setGoals(e.target.value)} placeholder="goals, one per line" />
          <button
            type="button"
            className="self-end px-3 py-1 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] text-[var(--primary)]"
            onClick={() =>
              updateProject(project.id, {
                note,
                contextSummary: ctx,
                techStack: stack.split(','),
                goals: goals.split('\n'),
              })
            }
          >
            SAVE DETAILS
          </button>
        </div>
      )}
    </div>
  );
}
