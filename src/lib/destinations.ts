/**
 * One registry for everywhere you can go.
 *
 * The cosmos, the drawer, the command bar and the search all read this file, so there is exactly one
 * order and one set of names in the product. Nothing here knows anything about a particular person:
 * the default order is what a first-time user needs first, in plain words. What adapts is added on
 * top, per browser, from that person's own use (see destUsage.ts) - never assumed, never shared.
 *
 * Three levels: group -> destination -> the parts inside it.
 * Every destination resolves to a real panel (view = the section App renders); none is a placeholder.
 */
import { DESTS } from './nav';

export interface DestNode {
  /** Stable key. Used for usage counts, so it must not change when a label is reworded. */
  id: string;
  /** The words a person would say. No internal jargon, no abbreviations only an insider knows. */
  label: string;
  /** One plain line: what you do here. */
  hint: string;
  /** The hash this destination opens at. */
  route: string;
  /** The section App renders (see SectionView). */
  view: string;
  /** Which inner tab to land on, when the destination has parts. */
  sub?: { name: string; id: string };
  /** Other words people type to find it. */
  aliases: string[];
  /** Default order for someone who has never used the app. Lower comes first. */
  rank: number;
  /** Which planet of the cosmos holds it, so the sky and the list agree. */
  planet?: string;
  /** Which moon of that planet, when the planet shows it as a moon. */
  moon?: string;
  children?: DestNode[];
}

export interface DestGroup {
  id: string;
  label: string;
  hint: string;
  rank: number;
  items: DestNode[];
}

const node = (n: Omit<DestNode, 'rank'> & { rank?: number }): DestNode => ({ rank: n.rank ?? 99, ...n });

/** Group 1: what anyone needs in the first minute. */
const START: DestNode[] = [
  node({
    id: 'chat', label: 'Chat', hint: 'Talk to JARVIS, or type a command.', route: 'chat', view: 'chat',
    aliases: ['ask', 'message', 'conversation', 'talk', 'prompt', 'assistant'], rank: 1, planet: 'agents', moon: 'Agents and skills',
  }),
  node({
    id: 'work/runs', label: 'Runs', hint: 'Start a job and read its steps and result.', route: 'work/runs', view: 'runs',
    aliases: ['run', 'start', 'job', 'agent run', 'steps', 'execute'], rank: 2, planet: 'agents', moon: 'Runs',
  }),
  node({
    id: 'work/activity', label: 'Activity', hint: 'Everything JARVIS did, step by step.', route: 'work/activity', view: 'activity',
    aliases: ['log', 'history', 'what happened', 'timeline'], rank: 3, planet: 'agents', moon: 'Runs',
  }),
];

/** Group 2: the work itself. */
const WORK: DestNode[] = [
  node({
    id: 'work/projects', label: 'Projects', hint: 'What you are building, with its plan and files.', route: 'work/projects', view: 'projects',
    aliases: ['project', 'build', 'plan', 'workspace'], rank: 1, planet: 'projects', moon: 'Projects',
  }),
  node({
    id: 'work/tasks', label: 'Tasks', hint: 'One-off things to do, and the jobs that repeat.', route: 'work/tasks', view: 'tasks',
    aliases: ['task', 'todo', 'to do', 'reminder', 'routine', 'recurring', 'schedule'], rank: 2, planet: 'projects', moon: 'Tasks',
    children: [
      { id: 'work/tasks/tasks', label: 'Tasks', hint: 'One-off things to do.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'tasks' }, aliases: ['todo'], rank: 1 },
      { id: 'work/tasks/routines', label: 'Routines', hint: 'Jobs that repeat on their own.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'routines' }, aliases: ['recurring', 'schedule'], rank: 2 },
    ],
  }),
  node({
    id: 'work/goals', label: 'Goals', hint: 'Long-term aims with a measure and a review date.', route: 'work/goals', view: 'goals',
    aliases: ['goal', 'objective', 'target', 'measure'], rank: 3, planet: 'projects', moon: 'Goals',
  }),
  node({
    id: 'work/crm', label: 'People and deals', hint: 'Contacts, and how far each deal has gone.', route: 'work/crm', view: 'crm',
    aliases: ['crm', 'contacts', 'deals', 'leads', 'customers', 'pipeline'], rank: 4, planet: 'projects', moon: 'Contacts and deals',
  }),
  node({
    id: 'work/pr', label: 'Pull requests', hint: 'Proposed code changes waiting for your approval.', route: 'work/pr', view: 'pr',
    aliases: ['pr', 'pull request', 'merge', 'code change', 'review', 'github'], rank: 5, planet: 'projects', moon: 'Pull requests',
  }),
];

/** Group 3: what JARVIS knows and what it can use. */
const KNOWLEDGE: DestNode[] = [
  node({
    id: 'library/files', label: 'Files', hint: 'Your documents, folders and new files.', route: 'library/files', view: 'files',
    aliases: ['file', 'document', 'drive', 'upload', 'folder', 'pdf'], rank: 1, planet: 'files', moon: 'Drive and the vault',
  }),
  node({
    id: 'library/memory', label: 'Memory', hint: 'What JARVIS remembers, and where it came from.', route: 'library/memory', view: 'memory',
    aliases: ['memory', 'remember', 'facts', 'knowledge', 'notes', 'recall'], rank: 2, planet: 'memory', moon: 'Core memory',
    children: [
      { id: 'library/memory/core', label: 'Core facts', hint: 'Facts you approved, each with its source.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'core' }, aliases: ['facts'], rank: 1 },
      { id: 'library/memory/knowledge', label: 'Saved material', hint: 'Files and text you chose to keep.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'knowledge' }, aliases: ['documents'], rank: 2 },
      { id: 'library/memory/list', label: 'Everything remembered', hint: 'The full list, searchable.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'list' }, aliases: ['all memory'], rank: 3 },
    ],
  }),
  node({
    id: 'library/wiki', label: 'Notes', hint: 'Pages of notes you keep.', route: 'library/wiki', view: 'wiki',
    aliases: ['wiki', 'note', 'page', 'write'], rank: 3, planet: 'memory', moon: 'Wiki',
  }),
  node({
    id: 'library/helpers', label: 'Agents and skills', hint: 'What JARVIS can do, and what it may spend.', route: 'library/helpers', view: 'helpers',
    aliases: ['agents', 'skills', 'plugins', 'helpers', 'registry', 'ceilings'], rank: 4, planet: 'agents', moon: 'Agents and skills',
    children: [
      { id: 'library/helpers/create', label: 'Create', hint: 'Add an agent, skill or plugin.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'files' }, aliases: ['new agent'], rank: 1 },
      { id: 'library/helpers/registry', label: 'Registry', hint: 'Everything installed. Drafts stay off until approved.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'registry' }, aliases: ['installed'], rank: 2 },
      { id: 'library/helpers/ceilings', label: 'Limits per agent', hint: 'The most risk and spend each agent may reach.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'ceilings' }, aliases: ['ceilings', 'caps'], rank: 3 },
    ],
  }),
  node({
    id: 'library/tools', label: 'Tools', hint: 'Outside services JARVIS may call.', route: 'library/tools', view: 'tools',
    aliases: ['tools', 'mcp', 'servers', 'integrations'], rank: 5, planet: 'tools', moon: 'Servers',
  }),
];

/** Group 4: what JARVIS is connected to. */
const CONNECT: DestNode[] = [
  node({
    id: 'settings/providers', label: 'AI providers', hint: 'Which models answer, their keys and limits.', route: 'settings/providers', view: 'providers',
    aliases: ['providers', 'models', 'keys', 'api', 'brain', 'groq', 'gemini', 'openai'], rank: 1, planet: 'providers', moon: 'Health',
    children: [
      { id: 'settings/providers/health', label: 'Health', hint: 'Which provider answered last, which are failing.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'health' }, aliases: ['status'], rank: 1 },
      { id: 'settings/providers/keys', label: 'Keys and limits', hint: 'Keys stay on the server. Set limits and test.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'keys' }, aliases: ['api key', 'quota'], rank: 2 },
      { id: 'settings/providers/order', label: 'Order', hint: 'Which provider is tried first.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'order' }, aliases: ['priority', 'ladder'], rank: 3 },
      { id: 'settings/providers/custom', label: 'Custom providers', hint: 'Add your own OpenAI-compatible service.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'custom' }, aliases: ['own model'], rank: 4 },
      { id: 'settings/providers/audit', label: 'Network audit', hint: 'Every network decision, in order.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'netaudit' }, aliases: ['audit', 'requests'], rank: 5 },
    ],
  }),
  node({
    id: 'settings/access', label: 'Accounts and permissions', hint: 'What JARVIS may do, and what it may spend.', route: 'settings/access', view: 'access',
    aliases: ['access', 'permissions', 'accounts', 'plans', 'spend', 'caps'], rank: 2, planet: 'governance', moon: 'Accounts and permissions',
  }),
  node({
    id: 'settings/google', label: 'Google', hint: 'Mail, calendar, sheets, docs: each with its own switch.', route: 'settings/google', view: 'google',
    aliases: ['google', 'gmail', 'email', 'mail', 'calendar', 'sheets', 'docs', 'youtube'], rank: 3,
    children: [
      { id: 'settings/google/products', label: 'Products and access', hint: 'Connect each product with its own level.', route: 'settings/google', view: 'google', sub: { name: 'google', id: 'google' }, aliases: ['connect'], rank: 1 },
      { id: 'settings/google/reply', label: 'Reply suggestion', hint: 'Draft a reply. Nothing is sent without you.', route: 'settings/google', view: 'google', sub: { name: 'google', id: 'reply' }, aliases: ['draft'], rank: 2 },
    ],
  }),
  node({
    id: 'settings/usage', label: 'Usage', hint: 'What was used per provider, and what is left.', route: 'settings/usage', view: 'usage',
    aliases: ['usage', 'cost', 'spend', 'quota', 'left', 'billing'], rank: 4, planet: 'providers', moon: 'Usage',
  }),
  node({
    id: 'settings/devices', label: 'Devices', hint: 'Machines and messaging links you paired.', route: 'settings/companion', view: 'companion',
    aliases: ['devices', 'computer', 'laptop', 'phone', 'telegram', 'pair'], rank: 5, planet: 'devices', moon: 'Your machines',
    children: [
      { id: 'settings/devices/machines', label: 'Your machines', hint: 'Pair, allow commands, or revoke.', route: 'settings/companion', view: 'companion', sub: { name: 'companion', id: 'devices' }, aliases: ['pair'], rank: 1 },
      { id: 'settings/devices/telegram', label: 'Telegram', hint: 'Notices out, messages in that wait for approval.', route: 'settings/companion', view: 'companion', sub: { name: 'companion', id: 'telegram' }, aliases: ['messaging'], rank: 2 },
    ],
  }),
];

/** Group 5: the app itself. */
const YOU: DestNode[] = [
  node({
    id: 'settings/prefs', label: 'Preferences', hint: 'Voice, language, privacy and account.', route: 'settings/prefs', view: 'prefs',
    aliases: ['settings', 'preferences', 'voice', 'language', 'privacy', 'password', 'theme', 'motion'], rank: 1,
  }),
  node({
    id: 'settings/audit', label: 'Security', hint: 'Self-check, defensive notes and hardening.', route: 'settings/audit', view: 'audit',
    aliases: ['security', 'audit', 'scan', 'hardening', 'kill switch'], rank: 2, planet: 'governance', moon: 'Audit',
  }),
  node({
    id: 'settings/guide', label: 'Help', hint: 'How to use JARVIS, in short steps.', route: 'settings/guide', view: 'guide',
    aliases: ['help', 'guide', 'how to', 'instructions', 'docs'], rank: 3,
  }),
];

export const GROUPS: DestGroup[] = [
  { id: 'start', label: 'Talk and run', hint: 'Ask, start, and see what happened.', rank: 1, items: START },
  { id: 'work', label: 'Your work', hint: 'What you are building and what is due.', rank: 2, items: WORK },
  { id: 'knowledge', label: 'What it knows', hint: 'Files, memory and what it may use.', rank: 3, items: KNOWLEDGE },
  { id: 'connect', label: 'Connections', hint: 'Models, accounts and devices.', rank: 4, items: CONNECT },
  { id: 'you', label: 'You and this app', hint: 'Your settings, safety and help.', rank: 5, items: YOU },
];

/** Every destination, one flat list. Children included: they are places you can go too. */
export const ALL_DESTS: DestNode[] = GROUPS.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]));
export const findDest = (id: string): DestNode | undefined => ALL_DESTS.find((d) => d.id === id);
export const groupOf = (id: string): DestGroup | undefined => GROUPS.find((g) => g.items.some((i) => i.id === id || (i.children ?? []).some((c) => c.id === id)));
export const destForRoute = (route: string): DestNode | undefined => ALL_DESTS.find((d) => d.route === route && !d.sub);

/** Every view the registry can open has to be a real panel. Guarded by tests. */
export const VIEWS: string[] = [...new Set(ALL_DESTS.map((d) => d.view))];

/** Section ids that App knows how to render, derived from nav.ts so the two can never drift apart. */
export const KNOWN_SECTIONS: string[] = ['chat', ...DESTS.flatMap((d) => d.sections.map((s) => s.id))];

/* ---------------------------------------------------------------------------------------------
 * Ordering. One function, used by the drawer, the command bar, the search results and the cosmos,
 * so the same place never appears in two different orders.
 * ------------------------------------------------------------------------------------------- */

export interface DestUse { n: number; at: number }
export type DestUsage = Record<string, DestUse>;

/** How long a visit keeps a destination near the top. After this it is back to the default order. */
export const RECENT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Default order for anyone on first use, then that person's own use on top:
 * places they actually opened in the last month come first, most opened first, most recent next;
 * everything else keeps the default order. Never reorders across groups.
 */
export function orderedItems(items: DestNode[], usage: DestUsage = {}, now = Date.now()): DestNode[] {
  const score = (d: DestNode): [number, number, number] => {
    const u = usage[d.id];
    const fresh = u && now - u.at < RECENT_MS && u.n > 0;
    return [fresh ? 0 : 1, fresh ? -u.n : 0, fresh ? -u.at : 0];
  };
  return [...items].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return a.rank - b.rank || a.label.localeCompare(b.label);
  });
}

export interface OrderedGroup extends DestGroup { items: DestNode[] }

export function orderedGroups(usage: DestUsage = {}, now = Date.now()): OrderedGroup[] {
  return [...GROUPS]
    .sort((a, b) => a.rank - b.rank)
    .map((g) => ({ ...g, items: orderedItems(g.items, usage, now).map((i) => (i.children?.length ? { ...i, children: orderedItems(i.children, usage, now) } : i)) }));
}

/** The same order as a flat list, for a command bar that shows one column. */
export function orderedFlat(usage: DestUsage = {}, now = Date.now()): DestNode[] {
  return orderedGroups(usage, now).flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]));
}

/**
 * Search over the names people actually type. An empty query returns nothing: the drawer shows the
 * groups instead of a wall of results.
 */
export function searchDestinations(query: string, usage: DestUsage = {}, limit = 10): DestNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const base = orderedFlat(usage);
  const scored: Array<{ d: DestNode; s: number; pos: number }> = [];
  base.forEach((d, pos) => {
    const label = d.label.toLowerCase();
    const group = (groupOf(d.id)?.label ?? '').toLowerCase();
    const aliases = d.aliases.join(' ').toLowerCase();
    const hint = d.hint.toLowerCase();
    let s = 0;
    if (label === q) s = 140;
    else if (label.startsWith(q)) s = 120;
    else if (aliases.includes(q)) s = 110;
    else if (label.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) s = 100;
    else if (label.includes(q)) s = 80;
    else if (words.every((w) => aliases.includes(w))) s = 60;
    else if (words.every((w) => hint.includes(w))) s = 40;
    else if (words.every((w) => group.includes(w) || label.includes(w) || aliases.includes(w))) s = 20;
    if (s > 0) scored.push({ d, s, pos });
  });
  return scored.sort((a, b) => b.s - a.s || a.pos - b.pos).slice(0, limit).map((x) => x.d);
}

/**
 * The moons a planet shows, in the one order. The default order is the planet's own list, untouched;
 * only the moons this person actually opened bubble up, most opened first. Nothing is ever dropped.
 */
export function moonsFor(planetId: string, fallback: string[], usage: DestUsage = {}, now = Date.now()): string[] {
  const used = ALL_DESTS.filter((d) => d.planet === planetId && d.moon && usage[d.id] && now - usage[d.id].at < RECENT_MS);
  const bubbled = orderedItems(used, usage, now).map((d) => d.moon as string);
  const seen = new Set(bubbled);
  return [...bubbled, ...fallback.filter((m) => !seen.has(m))];
}
