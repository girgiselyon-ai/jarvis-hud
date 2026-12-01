import { reportResult } from './toast';
import { dueState, listProjects, projectActivity, updateProject, type Project } from './projects';

const DAY = 86400000;
export const IDLE_DAYS = 30;
const REVIEW_KEY = 'jarvis.projects.lastReview';

/** Latest sign of life in a project: a chat, an edit, a memory approval, or its creation. */
export function lastActivityAt(p: Project): string {
  return projectActivity(p, 1)[0]?.at ?? p.createdAt;
}
export function idleDays(p: Project, now = new Date()): number {
  const t = new Date(lastActivityAt(p)).getTime();
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now.getTime() - t) / DAY));
}
/** Active projects with no activity for IDLE_DAYS or more and no step in progress. Only a suggestion; the user archives. */
export function archiveSuggestions(now = new Date(), projects: Project[] = listProjects()): Array<{ project: Project; days: number }> {
  return projects
    .filter((p) => (p.status ?? 'active') === 'active' && !(p.plan ?? []).some((x) => x.status === 'doing'))
    .map((p) => ({ project: p, days: idleDays(p, now) }))
    .filter((x) => x.days >= IDLE_DAYS)
    .sort((a, b) => b.days - a.days);
}
export function archiveProject(id: string): void {
  updateProject(id, { status: 'archived' }, 'user');
  reportResult('Project archived. Nothing was deleted; restore it from DETAILS.');
}

export interface ReviewLine { project: string; projectId: string; done: number; total: number; doing: string[]; overdue: string[]; next: string[]; idle: number; flags: string[] }
/** The weekly review, computed from stored data only: what is moving, what is late, what is stuck. */
export function weeklyReview(now = new Date(), projects: Project[] = listProjects()): ReviewLine[] {
  return projects.filter((p) => (p.status ?? 'active') === 'active').map((p) => {
    const plan = p.plan ?? [];
    const open = plan.filter((x) => x.status !== 'done');
    const flags: string[] = [];
    if (plan.length === 0) flags.push(p.planDraft ? 'plan draft waiting for you' : 'no plan');
    if (plan.length > 0 && open.length === 0) flags.push('all steps done: archive or add more');
    if (plan.length > 0 && open.length > 0 && !open.some((x) => x.status === 'doing')) flags.push('nothing in progress');
    if (!p.statusNote) flags.push('status note empty');
    if ((p.decisionDrafts ?? []).length) flags.push(`${p.decisionDrafts!.length} decision(s) waiting`);
    return {
      project: p.name, projectId: p.id, done: plan.length - open.length, total: plan.length,
      doing: open.filter((x) => x.status === 'doing').map((x) => x.title),
      overdue: open.filter((x) => dueState(x.due, now) === 'overdue').map((x) => `${x.title} (${x.due})`),
      next: open.filter((x) => x.status === 'todo').slice(0, 2).map((x) => x.title),
      idle: idleDays(p, now), flags,
    };
  });
}
export const reviewDue = (now = new Date()): boolean => {
  try { const t = Number(localStorage.getItem(REVIEW_KEY) ?? 0); return !t || now.getTime() - t >= 7 * DAY; } catch { return false; }
};
export const markReviewed = (now = new Date()): void => { try { localStorage.setItem(REVIEW_KEY, String(now.getTime())); } catch { /* private mode */ } };

/** One project as a Markdown file: brief, status, plan, decisions, notes, memory. Facts are the user's approved memory entries. */
export function projectMarkdown(p: Project, now = new Date()): string {
  const L: string[] = [`# ${p.name}`, '', `Exported ${now.toISOString().slice(0, 10)} . status: ${p.status ?? 'active'}`, ''];
  const b = p.brief ?? {};
  const brief = (['goal', 'audience', 'constraints', 'deadline'] as const).filter((k) => b[k]);
  if (brief.length) { L.push('## Brief'); for (const k of brief) L.push(`- ${k}: ${b[k]}`); L.push(''); }
  if (p.statusNote) L.push('## Where it stands', p.statusNote, '');
  if (p.contextSummary) L.push('## Context', p.contextSummary, '');
  const plan = p.plan ?? [];
  if (plan.length) { L.push('## Plan'); for (const s of plan) L.push(`- [${s.status === 'done' ? 'x' : s.status === 'doing' ? '~' : ' '}] ${s.title}${s.due ? ` (due ${s.due})` : ''}`); L.push(''); }
  const dec = p.decisions ?? [];
  if (dec.length) { L.push('## Decisions'); for (const d of dec) L.push(`- ${d.at.slice(0, 10)}: ${d.text}${d.why ? ` (because ${d.why})` : ''}`); L.push(''); }
  if (p.notes) L.push('## Notes', p.notes, '');
  if (p.facts.length) { L.push('## Memory'); for (const f of p.facts) L.push(`- ${f.text}`); L.push(''); }
  return L.join('\n');
}
export const exportFileName = (p: Project): string => `${p.name.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '-').replace(/^-|-$/g, '') || 'project'}.md`;
export function downloadProject(p: Project): void {
  const url = URL.createObjectURL(new Blob([projectMarkdown(p)], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = exportFileName(p);
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
