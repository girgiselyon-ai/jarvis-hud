// Pure helpers for the navigation aids: quick search, recent/pinned tabs, grouped sidebar, first-run steps.
// Nothing here changes what exists: every section stays in DESTS; these only help reach them.
import { DESTS, type Dest } from './nav.ts';

export interface NavHit { key: string; dest: Dest; section: string; label: string; path: string }

const ALIASES: Record<string, string> = {
  projects: 'goals', tasks: 'todo routines recurring schedule', runs: 'agent run steps', pr: 'github pull request repo',
  activity: 'log history audit', files: 'drive create upload', memory: 'core knowledge facts remember', wiki: 'notes pages',
  helpers: 'agents skills plugins registry create', tools: 'mcp servers',
  providers: 'health keys limits order models brain gemini groq', access: 'accounts plans spend caps', usage: 'cost quota left',
  companion: 'device pc laptop browser screenshot pair', audit: 'security scan hardening', google: 'google mail email calendar sheets docs tasks analytics youtube connect consent level',
  prefs: 'preferences voice language password privacy account', guide: 'help how to guide',
};

const ALL: NavHit[] = DESTS.flatMap((d) => d.sections.length === 0
  ? [{ key: d.id, dest: d.id, section: '', label: d.label, path: d.label }]
  : d.sections.map((s) => ({ key: `${d.id}/${s.id}`, dest: d.id, section: s.id, label: s.label, path: `${d.label} / ${s.label}` })));

export const navTargets = (): NavHit[] => ALL;
export const hashOf = (h: Pick<NavHit, 'dest' | 'section'>): string => (h.section ? `${h.dest}/${h.section}` : h.dest);
export const findTarget = (key: string): NavHit | undefined => ALL.find((x) => x.key === key);

/** Rank by label start, label word, then description and aliases. An empty query returns nothing. */
export function searchNav(query: string, limit = 8): NavHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: Array<{ h: NavHit; s: number }> = [];
  for (const d of DESTS) {
    const items: Array<{ h: NavHit; desc: string }> = d.sections.length === 0
      ? [{ h: ALL.find((x) => x.key === d.id)!, desc: '' }]
      : d.sections.map((s) => ({ h: ALL.find((x) => x.key === `${d.id}/${s.id}`)!, desc: `${s.desc} ${ALIASES[s.id] ?? ''}` }));
    for (const { h, desc } of items) {
      const label = h.label.toLowerCase();
      const hay = `${d.label.toLowerCase()} ${desc.toLowerCase()}`;
      const al = (ALIASES[h.section] ?? '').toLowerCase();
      const s = label.startsWith(q) ? 100 : label.split(/[^a-z0-9]+/).some((w) => w.startsWith(q)) ? 80 : label.includes(q) ? 60 : q.split(/\s+/).every((w) => al.includes(w)) ? 40 : q.split(/\s+/).every((w) => hay.includes(w)) ? 30 : 0;
      if (s > 0) scored.push({ h, s });
    }
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.h);
}

/** Most recent first, no duplicates, unknown keys dropped, capped. */
export function pushRecent(list: string[], key: string, cap = 4): string[] {
  if (!findTarget(key)) return list.filter((k) => !!findTarget(k)).slice(0, cap);
  return [key, ...list.filter((k) => k !== key && !!findTarget(k))].slice(0, cap);
}
export function togglePin(list: string[], key: string, cap = 6): string[] {
  const clean = list.filter((k) => !!findTarget(k));
  if (clean.includes(key)) return clean.filter((k) => k !== key);
  return findTarget(key) && clean.length < cap ? [...clean, key] : clean;
}
/** Pinned first, then recent that are not pinned. */
export const quickLinks = (pins: string[], recent: string[], cap = 6): NavHit[] =>
  [...pins, ...recent.filter((k) => !pins.includes(k))].map(findTarget).filter((x): x is NavHit => !!x).slice(0, cap);

/** Sidebar grouping. Display only: every section appears in exactly one group, in its old order within the group. */
export const SECTION_GROUPS: Partial<Record<Dest, Array<{ title: string; ids: string[] }>>> = {
  settings: [
    { title: 'PROVIDERS', ids: ['providers', 'access', 'usage'] },
    { title: 'CONNECTIONS', ids: ['companion', 'google'] },
    { title: 'SAFETY', ids: ['audit'] },
    { title: 'YOU', ids: ['prefs', 'guide'] },
  ],
  library: [
    { title: 'YOUR MATERIAL', ids: ['files', 'memory', 'wiki'] },
    { title: 'CAPABILITIES', ids: ['helpers', 'tools'] },
  ],
};
export function groupedSections(dest: Dest): Array<{ title: string; ids: string[] }> {
  const d = DESTS.find((x) => x.id === dest);
  if (!d) return [];
  const groups = SECTION_GROUPS[dest];
  if (!groups) return [{ title: '', ids: d.sections.map((s) => s.id) }];
  const used = new Set(groups.flatMap((g) => g.ids));
  const rest = d.sections.map((s) => s.id).filter((id) => !used.has(id));
  return rest.length ? [...groups, { title: 'MORE', ids: rest }] : groups;
}

export type StepId = 'google' | 'voice' | 'approvals';
export const FIRST_STEPS: Array<{ id: StepId; text: string; where: string }> = [
  { id: 'google', text: 'Connect Google so JARVIS can read your mail and calendar.', where: 'settings/google' },
  { id: 'voice', text: 'Say or type one command to JARVIS in CHAT.', where: 'chat' },
  { id: 'approvals', text: 'Open NOTIFY once and see where approvals wait.', where: 'home' },
];
export const stepsLeft = (done: Partial<Record<StepId, boolean>>): number => FIRST_STEPS.filter((s) => !done[s.id]).length;

/** Projects whose name matches what was typed in GO TO. "project x" and "مشروع x" work too. Only moves you; never runs anything. */
export function projectHits<T extends { id: string; name: string }>(query: string, projects: T[], limit = 4): T[] {
  const q = query.trim().toLowerCase().replace(/^(open |load |switch to )?(project|مشروع)\s+/, '');
  if (q.length < 2) return [];
  return projects.filter((p) => p.name.toLowerCase().includes(q)).slice(0, limit);
}
