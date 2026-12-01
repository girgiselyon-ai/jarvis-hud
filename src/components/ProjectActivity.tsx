import { projectActivity, type Project } from '../lib/projects';

const TAG = { chat: 'CHAT', change: 'CHANGE', memory: 'MEMORY' } as const;
/** The project's own timeline: chats, edits, memory approvals. Stored records only. */
export function ProjectActivity({ project }: { project: Project }) {
  const items = projectActivity(project);
  if (items.length === 0) return <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing recorded for this project yet.</div>;
  return (
    <div className="flex flex-col gap-1 font-mono-tech text-[10px]">
      {items.map((x, i) => (
        <div key={`${x.at}-${i}`} className="flex gap-2 border-b border-[rgba(var(--primary-rgb),0.1)] pb-1">
          <span className="text-[var(--text-dim)] shrink-0 w-24">{x.at.slice(5, 16).replace('T', ' ')}</span>
          <span className="text-[var(--primary)] shrink-0 w-14">{TAG[x.kind]}</span>
          <span className="text-[var(--text-main)] break-words">{x.text}</span>
        </div>
      ))}
    </div>
  );
}
