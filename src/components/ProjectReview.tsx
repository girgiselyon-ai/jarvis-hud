import { useSyncExternalStore } from 'react';
import { listProjects, subscribeProjects, switchProject } from '../lib/projects';
import { archiveProject, archiveSuggestions, markReviewed, weeklyReview } from '../lib/projectReview';

/** Weekly review and archive suggestions, computed from stored data. Nothing here changes a project unless you press ARCHIVE. */
export function ProjectReview({ onClose }: { onClose?: () => void }) {
  useSyncExternalStore(subscribeProjects, listProjects);
  const lines = weeklyReview();
  const idle = archiveSuggestions();
  return (
    <div className="flex flex-col gap-2 font-mono-tech text-[10px]" data-weekly-review>
      <div className="flex items-center justify-between"><span className="tracking-widest text-[var(--primary)]">WEEKLY REVIEW</span>
        <button type="button" className="hud-btn px-2 py-0.5" onClick={() => { markReviewed(); onClose?.(); }}>MARK REVIEWED</button></div>
      {lines.length === 0 && <span className="text-[var(--text-dim)]">No active projects.</span>}
      {lines.map((l) => (
        <button key={l.projectId} type="button" className="text-left border border-[rgba(var(--primary-rgb),0.22)] rounded-lg p-2 flex flex-col gap-0.5" onClick={() => { switchProject(l.projectId, false); window.location.hash = 'work/projects'; onClose?.(); }}>
          <span><b className="text-[var(--text-main)]">{l.project}</b> <span className="text-[var(--primary)]">{l.total ? `${l.done}/${l.total} done` : 'no plan'}</span> <span className="text-[var(--text-dim)]">. idle {l.idle}d</span></span>
          {l.doing.length > 0 && <span className="text-[var(--text-main)]">doing: {l.doing.join(', ')}</span>}
          {l.overdue.length > 0 && <span className="text-[var(--danger)]">overdue: {l.overdue.join(', ')}</span>}
          {l.next.length > 0 && <span className="text-[var(--text-dim)]">next: {l.next.join(', ')}</span>}
          {l.flags.length > 0 && <span className="text-[var(--alert)]">{l.flags.join(' . ')}</span>}
        </button>
      ))}
      {idle.length > 0 && (
        <>
          <span className="tracking-widest text-[var(--text-dim)]">ARCHIVE SUGGESTIONS</span>
          {idle.map(({ project, days }) => (
            <div key={project.id} className="border border-[rgba(var(--primary-rgb),0.22)] rounded-lg px-2 py-1.5 flex items-center gap-2">
              <span className="flex-1 break-words text-[var(--text-main)]">{project.name} <span className="text-[var(--text-dim)]">. nothing for {days} days. Archiving hides it from the lists; nothing is deleted.</span></span>
              <button type="button" className="hud-btn px-2 py-0.5" onClick={() => archiveProject(project.id)}>ARCHIVE</button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
