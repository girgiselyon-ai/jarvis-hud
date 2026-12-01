import { useSyncExternalStore } from 'react';
import { getActiveProject, listProjects, subscribeProjects, switchProject } from '../lib/projects';

/** Small dropdown that makes another project the active one. Switching only changes which project JARVIS uses; it moves no chats. */
export function ProjectSwitcher({ className = '' }: { className?: string }) {
  const projects = useSyncExternalStore(subscribeProjects, listProjects);
  const active = useSyncExternalStore(subscribeProjects, getActiveProject);
  const list = projects.filter((p) => (p.status ?? 'active') === 'active' || p.id === active?.id);
  if (list.length === 0) return null;
  return (
    <label className={`flex items-center gap-1.5 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)] ${className}`}>
      PROJECT
      <select value={active?.id ?? ''} aria-label="active project" onChange={(e) => { if (e.target.value) switchProject(e.target.value, false); }}
        className="bg-black/50 border border-[rgba(var(--primary-rgb),0.35)] rounded-lg px-2 py-0.5 text-[var(--text-main)] outline-none max-w-[11rem] truncate">
        {!active && <option value="">none selected</option>}
        {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}
