import { useEffect, useState } from 'react';
import { adoptPlanDraft, discardPlanDraft, projectOverview, updateProject, type PlanStep, type Project, type StepStatus } from '../lib/projects';

const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const NEXT: Record<StepStatus, StepStatus> = { todo: 'doing', doing: 'done', done: 'todo' };
const MARK: Record<StepStatus, string> = { todo: '[ ]', doing: '[~]', done: '[x]' };

/** The project's brief, where it stands, and its plan. JARVIS can only draft a plan; the user adopts it. */
export function ProjectPlan({ project }: { project: Project }) {
  const [brief, setBrief] = useState({ goal: '', audience: '', constraints: '', deadline: '' });
  const [where, setWhere] = useState('');
  const [step, setStep] = useState('');
  useEffect(() => {
    setBrief({ goal: project.brief?.goal ?? '', audience: project.brief?.audience ?? '', constraints: project.brief?.constraints ?? '', deadline: project.brief?.deadline ?? '' });
    setWhere(project.statusNote ?? '');
  }, [project.id, project.brief, project.statusNote]);
  const plan = project.plan ?? [];
  const ov = projectOverview(project);
  const setPlan = (steps: PlanStep[]) => updateProject(project.id, { plan: steps });
  return (
    <div className="flex flex-col gap-2.5 font-mono-tech text-[11px]">
      <div className="rounded-lg border border-[rgba(var(--primary-rgb),0.3)] bg-black/30 px-2.5 py-2 flex flex-col gap-1">
        <span className="text-[10px] tracking-widest text-[var(--primary)]">WHERE WE STAND</span>
        <span className="text-[var(--text-main)]">{ov.where || 'Not written yet. Add it below, or ask JARVIS.'}</span>
        <span className="text-[10px] tracking-widest text-[var(--primary)] mt-1">NEXT {ov.total ? `. ${ov.done}/${ov.total} DONE` : ''}</span>
        {ov.next.length === 0 ? <span className="text-[var(--text-dim)]">{ov.total ? 'Every step is done.' : 'No plan yet. Ask JARVIS to draft one in the chat, or add steps below.'}</span> : ov.next.map((x) => <span key={x.id} className="text-[var(--text-main)]">{MARK[x.status]} {x.title}{x.due ? ` . due ${x.due}` : ''}</span>)}
      </div>

      {project.planDraft && (
        <div className="border border-[var(--primary)] rounded-lg p-2 flex flex-col gap-1">
          <span className="text-[var(--primary)] tracking-widest text-[10px]">JARVIS DRAFTED A PLAN . NOT ACTIVE UNTIL YOU ADOPT IT</span>
          {project.planDraft.note && <span className="text-[var(--text-dim)]">{project.planDraft.note}</span>}
          {project.planDraft.steps.map((x, i) => <span key={x.id} className="text-[var(--text-main)]">{i + 1}. {x.title}</span>)}
          <div className="flex gap-2">
            <button type="button" className={btn} onClick={() => adoptPlanDraft(project.id)}>ADOPT PLAN</button>
            <button type="button" className={btn} onClick={() => discardPlanDraft(project.id)}>DISCARD</button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] tracking-widest text-[var(--text-dim)]">STEPS . click the box to move todo, doing, done</span>
        {plan.map((x) => (
          <div key={x.id} className="flex items-center gap-2 border-b border-[rgba(var(--primary-rgb),0.1)] pb-1">
            <button type="button" className="text-[var(--primary)] w-8 text-left" aria-label={`Mark ${x.title} as ${NEXT[x.status]}`} onClick={() => setPlan(plan.map((y) => (y.id === x.id ? { ...y, status: NEXT[x.status] } : y)))}>{MARK[x.status]}</button>
            <span className={`flex-1 break-words ${x.status === 'done' ? 'line-through text-[var(--text-dim)]' : 'text-[var(--text-main)]'}`}>{x.title}</span>
            <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" aria-label={`Remove ${x.title}`} onClick={() => setPlan(plan.filter((y) => y.id !== x.id))}>remove</button>
          </div>
        ))}
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (!step.trim()) return; setPlan([...plan, { id: '', title: step, status: 'todo' }]); setStep(''); }}>
          <input className={`${field} flex-1 min-w-0`} value={step} onChange={(e) => setStep(e.target.value)} placeholder="add a step" aria-label="add a step" maxLength={200} />
          <button type="submit" className={btn}>ADD</button>
        </form>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] tracking-widest text-[var(--text-dim)]">STATUS AND BRIEF</span>
        <textarea className={field} rows={2} value={where} onChange={(e) => setWhere(e.target.value)} placeholder="where things stand right now" maxLength={600} />
        <input className={field} value={brief.goal} onChange={(e) => setBrief({ ...brief, goal: e.target.value })} placeholder="goal" maxLength={400} />
        <input className={field} value={brief.audience} onChange={(e) => setBrief({ ...brief, audience: e.target.value })} placeholder="who it is for" maxLength={400} />
        <input className={field} value={brief.constraints} onChange={(e) => setBrief({ ...brief, constraints: e.target.value })} placeholder="constraints: budget, tools, rules" maxLength={400} />
        <input className={field} value={brief.deadline} onChange={(e) => setBrief({ ...brief, deadline: e.target.value })} placeholder="deadline or timeframe" maxLength={400} />
        <button type="button" className={`${btn} self-end`} onClick={() => updateProject(project.id, { brief, statusNote: where })}>SAVE</button>
      </div>
    </div>
  );
}
