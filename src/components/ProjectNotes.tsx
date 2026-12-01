import { useEffect, useState } from 'react';
import { executeCommand } from '../lib/jarvis';
import { noteProjectEvent, switchProject, updateProject, type Project } from '../lib/projects';

const AR = /[\u0600-\u06FF]/;
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

/** Free notes for the project. They are the user's own words; JARVIS reads them as data and can draft steps from them, never adopt. */
export function ProjectNotes({ project }: { project: Project }) {
  const [text, setText] = useState(project.notes ?? '');
  useEffect(() => { setText(project.notes ?? ''); }, [project.id, project.notes]);
  const dirty = text !== (project.notes ?? '');
  const toSteps = () => {
    if (dirty) updateProject(project.id, { notes: text });
    switchProject(project.id, true);
    executeCommand(AR.test(text)
      ? `اقرا ملاحظات مشروع "${project.name}" وحوّلها لخطوات في مسودة خطة. مش هتتفعل غير لما أوافق.`
      : `Read the notes of the project "${project.name}" and turn them into steps as a draft plan. It stays a draft until I adopt it.`);
    window.location.hash = 'chat';
  };
  return (
    <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
      <span className="text-[10px] tracking-widest text-[var(--text-dim)]">NOTES . write anything, JARVIS reads it as your notes</span>
      <textarea className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1.5 min-h-[160px] text-[var(--text-main)] outline-none" value={text} maxLength={6000} onChange={(e) => setText(e.target.value)} placeholder="ideas, links, things to remember, a brain dump" aria-label="project notes" />
      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" className={btn} disabled={!dirty} onClick={() => { updateProject(project.id, { notes: text }); noteProjectEvent(project.id, 'The user saved the project notes.'); }}>SAVE NOTES</button>
        <button type="button" className={btn} disabled={!text.trim()} onClick={toSteps} title="Opens the project chat and asks JARVIS to draft steps from the notes. You still adopt the plan.">NOTES TO DRAFT STEPS</button>
        <span className="text-[10px] text-[var(--text-dim)]">{dirty ? 'unsaved changes' : text ? 'saved' : ''}</span>
      </div>
    </div>
  );
}
