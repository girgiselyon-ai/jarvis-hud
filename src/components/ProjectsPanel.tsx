import { useEffect, useState } from 'react';
import {
  createProject,
  deleteProject,
  forgetFact,
  approveProposal,
  canUndo,
  getSyncStatus,
  listAudit,
  listProposals,
  rejectProposal,
  undoLast,
  rememberFact,
  setPasscode, lockNow,
  switchProject,
  useProjects,
} from '../lib/projects';
import { ProjectReview } from './ProjectReview';
import { downloadProject } from '../lib/projectReview';
import { ProjectNotes } from './ProjectNotes';
import { ProjectFiles } from './ProjectFiles';
import { ProjectDecisions } from './ProjectDecisions';
import { PROJECT_TEMPLATES, templateById } from '../lib/projectTemplates';
import { ProjectActivity } from './ProjectActivity';
import { ProjectsDashboard } from './ProjectsDashboard';
import { ProjectPlan } from './ProjectPlan';
import { ProjectDetails } from './ProjectDetails';
import { SectionBar, savedBarSection } from './TabFrame';
import { logTerminal } from '../lib/store';

export function ProjectsPanel() {
  const { projects, active } = useProjects();
  const [newName, setNewName] = useState('');
  const [factText, setFactText] = useState('');
  const [code, setCode] = useState('');
  const status = getSyncStatus();
  const [showAudit, setShowAudit] = useState(false);
  const [sec, setSec] = useState<'plan' | 'details' | 'memory' | 'activity' | 'notes' | 'decisions' | 'files'>((savedBarSection('projects') as 'plan' | 'details' | 'memory' | 'activity' | 'notes' | 'decisions' | 'files') || 'plan')
  const [review, setReview] = useState(false);
  useEffect(() => {
    const open = () => { try { if (sessionStorage.getItem('jarvis_open_review')) { sessionStorage.removeItem('jarvis_open_review'); setReview(true); } } catch { /* private mode */ } };
    open();
    window.addEventListener('jarvis:open-review', open);
    return () => window.removeEventListener('jarvis:open-review', open);
  }, []);
  const [wiz, setWiz] = useState<{ name: string; goal: string; audience: string; constraints: string; deadline: string; template: string } | null>(null);
  const pending = listProposals();
  const undoLabel = canUndo();

  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel px-3.5 py-2 flex flex-col gap-2">
        <div className="font-mono-tech text-[10px] tracking-wider text-[var(--text-dim)] flex items-center justify-between flex-wrap gap-2">
          <span>
            MEMORY LINK:{' '}
            <span className={status === 'synced' ? 'text-[var(--primary)]' : status === 'locked' ? 'text-[var(--alert)]' : ''}>
              {status === 'synced' ? 'SYNCED' : status === 'locked' ? 'LOCKED' : status === 'offline' ? 'LOCAL ONLY' : 'CHECKING'}
            </span>
            {' . '}{projects.length} PROJECT{projects.length === 1 ? '' : 'S'}
          </span>
          <span className="flex gap-3 tracking-widest">
            <button type="button" disabled={!undoLabel} className={undoLabel ? 'text-[var(--primary)]' : 'text-[var(--text-dim)] opacity-50'} onClick={() => undoLast()}>UNDO LAST</button>
            <button type="button" className="text-[var(--text-dim)]" onClick={() => setShowAudit((v) => !v)}>{showAudit ? 'HIDE LOG' : 'MEMORY LOG'}</button>
            <button type="button" onClick={() => void lockNow()} className="text-[var(--primary)]">LOCK</button>
          </span>
        </div>
        {status === 'locked' && (
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (!code.trim()) return; void setPasscode(code).then(() => setCode('')); }}>
            <input type="password" value={code} onChange={(event) => setCode(event.target.value)} placeholder="memory passcode" autoComplete="off" className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none" />
            <button type="submit" className="hud-btn px-3 font-mono-tech text-[10px] tracking-widest">UNLOCK</button>
          </form>
        )}
        {showAudit && (
          <div className="max-h-32 overflow-y-auto flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">
            {listAudit().length === 0 ? <span>No memory activity yet.</span> : listAudit().slice(0, 12).map((entry) => (
              <span key={entry.id}>{entry.at.slice(11, 16)} {entry.actor.toUpperCase()} {entry.action} {entry.detail.slice(0, 60)}</span>
            ))}
          </div>
        )}
      </div>

      {pending.length > 0 && (
        <div className="hud-panel px-3.5 py-2 flex flex-col gap-1.5 font-mono-tech text-xs border border-[var(--alert)]/50">
          <span className="text-[10px] tracking-widest text-[var(--alert)]">WAITING FOR YOU // {pending.length} MEMORY PROPOSAL(S)</span>
          {pending.map((item) => (
            <div key={item.id} className="rounded-lg border border-[var(--alert)]/40 bg-black/30 px-2.5 py-1.5 flex flex-col gap-1">
              <span className="text-[var(--text-main)] leading-snug">{item.text}</span>
              <span className="text-[10px] text-[var(--text-dim)]">for {item.projectName}</span>
              <div className="flex gap-3 text-[10px] tracking-widest">
                <button type="button" className="text-[var(--primary)]" onClick={() => approveProposal(item.id)}>APPROVE</button>
                <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => rejectProposal(item.id)}>REJECT</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ProjectsDashboard />
      <div className="flex gap-2 flex-wrap items-center"><button type="button" className="hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest" onClick={() => setReview((v) => !v)}>{review ? 'CLOSE WEEKLY REVIEW' : 'WEEKLY REVIEW'}</button></div>
      {review && <div className="hud-panel px-3.5 py-2"><ProjectReview onClose={() => setReview(false)} /></div>}
      <div className="grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-3">
        <div className="hud-panel corner-brackets p-3 flex flex-col gap-2 lg:max-h-[65vh]">
          <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); if (!newName.trim()) return; const project = createProject(newName); logTerminal(`PROJECT CREATED: ${project.name.toUpperCase()}`, 'info'); setNewName(''); }}>
            <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="new project name" aria-label="new project name" className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1.5 font-mono-tech text-[11px] text-[var(--text-main)] outline-none focus:border-[rgba(var(--primary-rgb),0.5)]" />
            <button type="submit" className="hud-btn px-2.5 font-orbitron text-[10px] tracking-widest">+ ADD</button>
          </form>
          <button type="button" className="hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest" onClick={() => setWiz(wiz ? null : { name: newName, goal: '', audience: '', constraints: '', deadline: '', template: 'blank' })}>{wiz ? 'CLOSE WIZARD' : 'NEW PROJECT WIZARD'}</button>
          {wiz && (
            <form className="flex flex-col gap-1.5 font-mono-tech text-[11px]" onSubmit={(e) => {
              e.preventDefault();
              if (!wiz.name.trim()) return;
              const project = createProject(wiz.name, '', { ...(templateById(wiz.template)?.steps.length ? { planDraft: { steps: templateById(wiz.template)!.steps.map((t) => ({ id: '', title: t, status: 'todo' as const })), note: `From the ${templateById(wiz.template)!.label} template. Edit it, then adopt it.`, at: new Date().toISOString() } } : {}), brief: { goal: wiz.goal, audience: wiz.audience, constraints: wiz.constraints, deadline: wiz.deadline }, ...(wiz.goal.trim() ? { goals: [wiz.goal] } : {}), ...(wiz.audience.trim() || wiz.constraints.trim() || wiz.deadline.trim() ? { contextSummary: [wiz.audience && `For: ${wiz.audience}`, wiz.constraints && `Constraints: ${wiz.constraints}`, wiz.deadline && `Deadline: ${wiz.deadline}`].filter(Boolean).join('. ') } : {}) });
              switchProject(project.id, true);
              logTerminal(`PROJECT CREATED: ${project.name.toUpperCase()}`, 'info');
              setWiz(null); setNewName(''); setSec('plan');
            }}>
              {([['name', 'project name (required)'], ['goal', 'what is it for?'], ['audience', 'who is it for?'], ['constraints', 'constraints: budget, tools, rules'], ['deadline', 'deadline or timeframe']] as const).map(([k, ph]) => (
                <input key={k} value={wiz[k]} onChange={(e) => setWiz({ ...wiz, [k]: e.target.value })} placeholder={ph} aria-label={ph} maxLength={k === 'name' ? 80 : 400} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 text-[var(--text-main)] outline-none" />
              ))}
              <label className="flex items-center gap-2 text-[10px] text-[var(--text-dim)]">TEMPLATE <select value={wiz.template} onChange={(e) => setWiz({ ...wiz, template: e.target.value })} aria-label="project template" className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 text-[var(--text-main)]">{PROJECT_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select> <span>a starter plan DRAFT you edit and adopt</span></label>
              <span className="text-[10px] text-[var(--text-dim)]">Skip what you do not know yet. In the chat, ask JARVIS to plan it or to ask you the rest. Its folder on Drive or your device comes in a later stage.</span>
              <button type="submit" className="hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest">CREATE PROJECT</button>
            </form>
          )}
          {projects.length === 0 ? (
            <p className="font-mono-tech text-[11px] text-[var(--text-dim)] leading-relaxed">No projects yet. Name one above and JARVIS keeps its own folder and memory for it.</p>
          ) : (
            <div className="flex flex-col gap-1.5 font-mono-tech text-xs overflow-y-auto">
              {projects.map((project) => (
                <div key={project.id} className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors ${active?.id === project.id ? 'border-[rgba(var(--primary-rgb),0.6)] bg-[rgba(var(--primary-rgb),0.1)]' : 'border-[rgba(var(--primary-rgb),0.15)] bg-black/30'}`}>
                  <button type="button" className="flex flex-col items-start text-left flex-1 min-w-0" onClick={() => { const switched = switchProject(project.id, true); if (switched) logTerminal(`PROJECT LINK: ${switched.name.toUpperCase()}`, 'info'); }}>
                    <span className="font-semibold tracking-wider text-[var(--text-main)] truncate max-w-full">{project.name}</span>
                    <span className="text-[10px] text-[var(--text-dim)]">{project.facts.length} memory entries . {(project.status ?? 'active').toUpperCase()}{active?.id === project.id ? ' . OPEN' : ''}</span>
                  </button>
                  <button type="button" aria-label={`Delete ${project.name}`} className="text-[10px] text-[var(--text-dim)] hover:text-[var(--alert)] px-1" onClick={() => { if (window.confirm(`Delete the project "${project.name}" and its memory?`) && deleteProject(project.id)) logTerminal(`PROJECT ${project.name.toUpperCase()} REMOVED.`, 'warn'); }}>✕</button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="hud-panel corner-brackets p-3.5 flex flex-col gap-3">
          {!active ? (
            <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">Pick a project on the left, or create one. The open project is the one JARVIS uses while you chat.</p>
          ) : (
            <>
              <div className="panel-header pb-2 font-orbitron text-xs font-bold tracking-widest text-[var(--primary)] truncate">{active.name.toUpperCase()}</div>
              <button type="button" className="hud-btn px-2 py-0.5 self-end font-mono-tech text-[10px]" onClick={() => downloadProject(active)} title="Download this project as a Markdown file: brief, plan, decisions, notes, memory">EXPORT .MD</button>
              <SectionBar label="project sections" cur={sec} onPick={(id) => setSec(id as typeof sec)} items={[
                { id: 'plan', label: 'PLAN', badge: (active.plan ?? []).filter((x) => x.status !== 'done').length },
                { id: 'memory', label: 'MEMORY', badge: active.facts.length },
                { id: 'notes', label: 'NOTES' },
                { id: 'files', label: 'FILES' },
                { id: 'decisions', label: 'DECISIONS', badge: (active.decisionDrafts ?? []).length },
                { id: 'activity', label: 'ACTIVITY' },
                { id: 'details', label: 'DETAILS' },
              ]} />
              {sec === 'plan' && <ProjectPlan project={active} />}
              {sec === 'notes' && <ProjectNotes project={active} />}
              {sec === 'files' && <ProjectFiles project={active} />}
              {sec === 'decisions' && <ProjectDecisions project={active} />}
              {sec === 'activity' && <ProjectActivity project={active} />}
              {sec === 'details' && <ProjectDetails project={active} always />}
              {sec === 'memory' && (
                <div className="flex flex-col gap-2">
                  <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); if (!factText.trim()) return; rememberFact(factText); setFactText(''); }}>
                    <input value={factText} onChange={(event) => setFactText(event.target.value)} placeholder="add to this project's memory" aria-label="add memory" className="flex-1 min-w-0 bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1.5 font-mono-tech text-[11px] text-[var(--text-main)] outline-none focus:border-[rgba(var(--primary-rgb),0.5)]" />
                    <button type="submit" className="hud-btn px-2.5 font-orbitron text-[10px] tracking-widest">SAVE</button>
                  </form>
                  {active.facts.length === 0 ? (
                    <span className="font-mono-tech text-[11px] text-[var(--text-dim)]">Empty. Say "remember ..." in the chat or add one above.</span>
                  ) : (
                    <ul className="flex flex-col gap-1 max-h-[50vh] overflow-y-auto">
                      {active.facts.map((fact) => (
                        <li key={fact.id} className="flex items-start justify-between gap-2 font-mono-tech text-[11px] text-[var(--text-main)] border-b border-[rgba(var(--primary-rgb),0.1)] pb-1">
                          <span className="flex-1 break-words">{fact.text}</span>
                          <button type="button" aria-label="Forget this" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => { if (window.confirm('Forget this note for the project? It cannot be restored.')) forgetFact(fact.id); }}>✕</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
