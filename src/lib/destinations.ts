/**
 * One registry for everywhere you can go.
 *
 * The shape is the shape he already knows: the four header tabs (WORK, CHAT, LIBRARY, SETTINGS), the
 * sub-tabs that sat under each of them, in their old order and with their old names, and then what
 * lives inside each one. HOME is not a tab: it is the cosmos itself.
 *
 * The tree has no depth limit in the model; six levels are supported and rendered. Ordering lives
 * here and nowhere else, so the drawer, the command bar, the search and the sky never disagree.
 *
 * Two invariants, both enforced by tests:
 *   - one id, one home: no id appears twice at any depth
 *   - a node belongs to exactly one parent: nothing is rendered by a parent that does not own it
 *
 * Default order is the old order, which is the order a first-time user gets. What adapts is added on
 * top per browser from that person's own use (see destUsage.ts), never assumed and never shared.
 */
import { DESTS } from './nav';

export interface DestNode {
  /** Stable key, used for usage counts: it must not change when a label is reworded. */
  id: string;
  /** The name he knows. A recognisable name is never replaced by a nicer one. */
  label: string;
  /** One plain line: what you do here. */
  hint: string;
  /** The hash this destination opens at. */
  route: string;
  /** The panel App renders (see SectionView). */
  view: string;
  /** Inner tab to land on, when the destination sits inside a SubTabs panel. */
  sub?: { name: string; id: string };
  /** Inner section to land on, when the destination sits inside a SectionBar panel. */
  bar?: { name: string; id: string };
  /** Other words people type to find it. */
  aliases: string[];
  /** Which planet of the cosmos holds it, so the sky and the list agree. */
  planet?: string;
  /** Which moon of that planet, when the planet shows it as a moon. */
  moon?: string;
  children?: DestNode[];
}

export interface DestTab {
  id: string;
  label: string;
  hint: string;
  items: DestNode[];
}

/** Supported nesting depth. The model is a tree; this is what the drawer is built to render well. */
export const MAX_DEPTH = 6;

const n = (node: Omit<DestNode, 'aliases'> & { aliases?: string[] }): DestNode => ({ aliases: [], ...node });

/* WORK --------------------------------------------------------------------------------------- */
const PROJECTS = n({
  id: 'work/projects', label: 'PROJECTS', hint: 'What you are building, with its plan and files.', route: 'work/projects', view: 'projects',
  aliases: ['project', 'build', 'plan', 'workspace'], planet: 'projects', moon: 'Projects',
  children: [
    n({ id: 'work/projects/plan', label: 'PLAN', hint: 'The steps of the open project.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'plan' }, aliases: ['steps'], children: [
      n({ id: 'work/projects/plan/done', label: 'DONE', hint: 'Steps already finished.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'plan' }, aliases: ['finished'] }),
      n({ id: 'work/projects/plan/open', label: 'OPEN', hint: 'Steps still to do.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'plan' }, aliases: ['remaining', 'todo'] }),
    ] }),
    n({ id: 'work/projects/memory', label: 'MEMORY', hint: 'What this project remembers.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'memory' }, aliases: ['facts'] }),
    n({ id: 'work/projects/notes', label: 'NOTES', hint: 'Notes written on this project.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'notes' }, aliases: ['write'] }),
    n({ id: 'work/projects/files', label: 'FILES', hint: 'Files attached to this project.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'files' }, aliases: ['attachments'] }),
    n({ id: 'work/projects/decisions', label: 'DECISIONS', hint: 'Choices made, and why.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'decisions' }, aliases: ['why'] }),
    n({ id: 'work/projects/activity', label: 'ACTIVITY', hint: 'What happened on this project.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'activity' }, aliases: ['log', 'history'] }),
    n({ id: 'work/projects/details', label: 'DETAILS', hint: 'The brief and the settings of the project.', route: 'work/projects', view: 'projects', bar: { name: 'projects', id: 'details' }, aliases: ['brief'] }),
  ],
});
const TASKS = n({
  id: 'work/tasks', label: 'TASKS & ROUTINES', hint: 'One-off things to do, and the jobs that repeat.', route: 'work/tasks', view: 'tasks',
  aliases: ['task', 'todo', 'routine', 'recurring', 'schedule'], planet: 'projects', moon: 'Tasks',
  children: [
    n({ id: 'work/tasks/tasks', label: 'TASKS', hint: 'One-off things to do.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'tasks' }, aliases: ['todo'], children: [
      n({ id: 'work/tasks/tasks/open', label: 'OPEN', hint: 'Still to do.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'tasks' }, aliases: ['remaining'] }),
      n({ id: 'work/tasks/tasks/done', label: 'DONE', hint: 'Finished tasks.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'tasks' }, aliases: ['closed'] }),
    ] }),
    n({ id: 'work/tasks/routines', label: 'ROUTINES', hint: 'Jobs that repeat on their own.', route: 'work/tasks', view: 'tasks', sub: { name: 'tasks', id: 'routines' }, aliases: ['recurring', 'schedule'] }),
  ],
});

/* CHAT --------------------------------------------------------------------------------------- */
const CHAT = n({
  id: 'chat', label: 'CHAT', hint: 'Talk to JARVIS, or type a command.', route: 'chat', view: 'chat',
  aliases: ['ask', 'message', 'conversation', 'talk', 'prompt', 'assistant'], planet: 'agents', moon: 'Agents and skills',
  children: [
    n({ id: 'chat/conversations', label: 'CONVERSATIONS', hint: 'Every thread, newest first.', route: 'chat', view: 'chat', aliases: ['threads', 'history'] }),
    n({ id: 'chat/approvals', label: 'WAITING FOR YOU', hint: 'Decisions only you can make.', route: 'chat', view: 'chat', aliases: ['approvals', 'pending'] }),
  ],
});

/* LIBRARY ------------------------------------------------------------------------------------ */
const FILES = n({
  id: 'library/files', label: 'FILES', hint: 'Your documents, folders and new files.', route: 'library/files', view: 'files',
  aliases: ['file', 'document', 'drive', 'upload', 'folder', 'pdf'], planet: 'files', moon: 'Drive and the vault',
  children: [
    n({ id: 'library/files/studio', label: 'FILE STUDIO', hint: 'Make a file and save it.', route: 'library/files', view: 'files', bar: { name: 'files', id: 'studio' }, aliases: ['create', 'new file'] }),
    n({ id: 'library/files/media', label: 'MEDIA', hint: 'Images and recordings.', route: 'library/files', view: 'files', bar: { name: 'files', id: 'media' }, aliases: ['photos', 'video'] }),
    n({ id: 'library/files/drive', label: 'GOOGLE DRIVE', hint: 'Big files, kept in your own Drive.', route: 'library/files', view: 'files', bar: { name: 'files', id: 'drive' }, aliases: ['drive', 'cloud'] }),
    n({ id: 'library/files/vault', label: 'VAULT', hint: 'Small files JARVIS keeps for you.', route: 'library/files', view: 'files', bar: { name: 'files', id: 'vault' }, aliases: ['storage'] }),
  ],
});
const MEMORY = n({
  id: 'library/memory', label: 'MEMORY & KNOWLEDGE', hint: 'What JARVIS remembers, and where it came from.', route: 'library/memory', view: 'memory',
  aliases: ['memory', 'remember', 'facts', 'knowledge', 'recall'], planet: 'memory', moon: 'Core memory',
  children: [
    n({ id: 'library/memory/core', label: 'CORE', hint: 'Facts you approved, each with its source.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'core' }, aliases: ['facts', 'approved'] }),
    n({ id: 'library/memory/knowledge', label: 'KNOWLEDGE', hint: 'Files and text you chose to keep.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'knowledge' }, aliases: ['documents', 'upload'] }),
    n({ id: 'library/memory/list', label: 'LIST', hint: 'The full list, searchable.', route: 'library/memory', view: 'memory', sub: { name: 'memory', id: 'list' }, aliases: ['all memory', 'everything'] }),
  ],
});
const HELPERS = n({
  id: 'library/helpers', label: 'HELPERS', hint: 'Agents, skills and plugins, and what each may do.', route: 'library/helpers', view: 'helpers',
  aliases: ['agents', 'skills', 'plugins', 'helpers', 'registry', 'ceilings'], planet: 'agents', moon: 'Agents and skills',
  children: [
    n({ id: 'library/helpers/create', label: 'CREATE', hint: 'Add an agent, skill, plugin or runner.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'files' }, aliases: ['new agent'] }),
    n({ id: 'library/helpers/registry', label: 'REGISTRY', hint: 'Everything installed. Drafts stay off until approved.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'registry' }, aliases: ['installed'] }),
    n({ id: 'library/helpers/ceilings', label: 'AGENT CEILINGS', hint: 'The most risk and spend each agent may reach.', route: 'library/helpers', view: 'helpers', sub: { name: 'helpers', id: 'ceilings' }, aliases: ['caps', 'limits'] }),
  ],
});

/* SETTINGS ----------------------------------------------------------------------------------- */
const PROVIDERS = n({
  id: 'settings/providers', label: 'PROVIDERS', hint: 'Which models answer, their keys and limits.', route: 'settings/providers', view: 'providers',
  aliases: ['providers', 'models', 'keys', 'api', 'brain', 'groq', 'gemini', 'openai'], planet: 'providers', moon: 'Health',
  children: [
    n({ id: 'settings/providers/health', label: 'HEALTH', hint: 'Which provider answered last, which are failing.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'health' }, aliases: ['status'] }),
    n({ id: 'settings/providers/keys', label: 'KEYS & LIMITS', hint: 'Keys stay on the server. Set limits and test.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'keys' }, aliases: ['api key', 'quota'] }),
    n({ id: 'settings/providers/custom', label: 'CUSTOM PROVIDERS', hint: 'Add your own OpenAI-compatible service.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'custom' }, aliases: ['own model'] }),
    n({ id: 'settings/providers/order', label: 'ORDER', hint: 'Which provider is tried first.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'order' }, aliases: ['priority', 'ladder'] }),
    n({ id: 'settings/providers/audit', label: 'AUDIT', hint: 'Every network decision, in order.', route: 'settings/providers', view: 'providers', sub: { name: 'providers', id: 'netaudit' }, aliases: ['requests', 'network'] }),
  ],
});
const ACCESS = n({
  id: 'settings/access', label: 'ACCESS CENTER', hint: 'Accounts per provider, plans and spend caps.', route: 'settings/access', view: 'access',
  aliases: ['access', 'permissions', 'accounts', 'plans', 'spend', 'caps'], planet: 'governance', moon: 'Accounts and permissions',
});
const DEVICES = n({
  id: 'settings/companion', label: 'DEVICES & ACCESS', hint: 'Machines and messaging links you paired.', route: 'settings/companion', view: 'companion',
  aliases: ['devices', 'computer', 'laptop', 'phone', 'telegram', 'pair'], planet: 'devices', moon: 'Your machines',
  children: [
    n({ id: 'settings/companion/devices', label: 'DEVICES', hint: 'Pair, allow commands, or revoke.', route: 'settings/companion', view: 'companion', sub: { name: 'companion', id: 'devices' }, aliases: ['pair', 'machines'] }),
    n({ id: 'settings/companion/telegram', label: 'TELEGRAM', hint: 'Notices out, messages in that wait for approval.', route: 'settings/companion', view: 'companion', sub: { name: 'companion', id: 'telegram' }, aliases: ['messaging'] }),
  ],
});
const GOOGLE = n({
  id: 'settings/google', label: 'GOOGLE', hint: 'Mail, calendar, sheets, docs: each with its own switch.', route: 'settings/google', view: 'google',
  aliases: ['google', 'gmail', 'email', 'mail', 'calendar', 'sheets', 'docs', 'youtube'], planet: 'governance', moon: 'Accounts and permissions',
  children: [
    n({ id: 'settings/google/products', label: 'PRODUCTS & ACCESS', hint: 'Connect each product with its own level.', route: 'settings/google', view: 'google', sub: { name: 'google', id: 'google' }, aliases: ['connect'] }),
    n({ id: 'settings/google/reply', label: 'REPLY SUGGESTION', hint: 'Draft a reply. Nothing is sent without you.', route: 'settings/google', view: 'google', sub: { name: 'google', id: 'reply' }, aliases: ['draft'] }),
  ],
});

/**
 * The four header tabs, in their old order, with the old sub-tabs under each. HOME is not here: it is
 * the cosmos, which is where the app already is.
 */
export const TABS: DestTab[] = [
  { id: 'work', label: 'WORK', hint: 'What you are building, and what is due.', items: [
    PROJECTS,
    n({ id: 'work/goals', label: 'GOALS', hint: 'Long-term aims with a measure and a review date.', route: 'work/goals', view: 'goals', aliases: ['goal', 'objective', 'target', 'measure'], planet: 'projects', moon: 'Goals' }),
    n({ id: 'work/crm', label: 'CRM', hint: 'Contacts, and how far each deal has gone.', route: 'work/crm', view: 'crm', aliases: ['contacts', 'deals', 'leads', 'customers', 'pipeline'], planet: 'projects', moon: 'Contacts and deals' }),
    TASKS,
    n({ id: 'work/runs', label: 'RUNS', hint: 'Start a job and read its steps and result.', route: 'work/runs', view: 'runs', aliases: ['run', 'start', 'job', 'steps', 'execute'], planet: 'agents', moon: 'Runs' }),
    n({ id: 'work/pr', label: 'PULL REQUESTS', hint: 'Proposed code changes waiting for your approval.', route: 'work/pr', view: 'pr', aliases: ['pr', 'pull request', 'merge', 'code change', 'review', 'github'], planet: 'projects', moon: 'Pull requests' }),
    n({ id: 'work/activity', label: 'ACTIVITY', hint: 'Everything JARVIS did, step by step.', route: 'work/activity', view: 'activity', aliases: ['log', 'history', 'what happened', 'timeline'], planet: 'agents', moon: 'Runs' }),
  ] },
  { id: 'chat', label: 'CHAT', hint: 'The conversation, and what waits for you.', items: [CHAT] },
  { id: 'library', label: 'LIBRARY', hint: 'Your material, and what JARVIS may use.', items: [
    FILES,
    MEMORY,
    n({ id: 'library/wiki', label: 'WIKI', hint: 'Notes organised as pages.', route: 'library/wiki', view: 'wiki', aliases: ['wiki', 'notes', 'page', 'write'], planet: 'memory', moon: 'Wiki' }),
    HELPERS,
    n({ id: 'library/tools', label: 'TOOLS (MCP)', hint: 'Servers JARVIS may call. Write tools need your approval.', route: 'library/tools', view: 'tools', aliases: ['tools', 'mcp', 'servers', 'integrations'], planet: 'tools', moon: 'Servers' }),
  ] },
  { id: 'settings', label: 'SETTINGS', hint: 'Models, accounts, safety and how it behaves.', items: [
    PROVIDERS,
    ACCESS,
    n({ id: 'settings/usage', label: 'USAGE', hint: 'What was used per provider, and what is left.', route: 'settings/usage', view: 'usage', aliases: ['usage', 'cost', 'spend', 'quota', 'left', 'billing'], planet: 'providers', moon: 'Usage' }),
    DEVICES,
    n({ id: 'settings/audit', label: 'SECURITY & AUDIT', hint: 'Self-check, defensive notes and hardening.', route: 'settings/audit', view: 'audit', aliases: ['security', 'audit', 'scan', 'hardening', 'kill switch'], planet: 'governance', moon: 'Audit' }),
    GOOGLE,
    n({ id: 'settings/prefs', label: 'PREFERENCES', hint: 'Voice, language, privacy, motion and account.', route: 'settings/prefs', view: 'prefs', aliases: ['settings', 'preferences', 'voice', 'language', 'privacy', 'password', 'theme', 'motion'] }),
    n({ id: 'settings/guide', label: 'HELP', hint: 'How to use JARVIS, in short steps.', route: 'settings/guide', view: 'guide', aliases: ['help', 'guide', 'how to', 'instructions', 'docs'] }),
  ] },
];

/** Every node at every depth, in display order. Children included: they are places you can go too. */
export function walkNodes(nodes: DestNode[], depth = 2): Array<{ node: DestNode; depth: number; parents: DestNode[] }> {
  const out: Array<{ node: DestNode; depth: number; parents: DestNode[] }> = [];
  const step = (list: DestNode[], d: number, parents: DestNode[]) => {
    for (const node of list) {
      out.push({ node, depth: d, parents });
      if (node.children?.length) step(node.children, d + 1, [...parents, node]);
    }
  };
  step(nodes, depth, []);
  return out;
}

export const ALL_DESTS: DestNode[] = walkNodes(TABS.flatMap((t) => t.items)).map((x) => x.node);
export const findDest = (id: string): DestNode | undefined => ALL_DESTS.find((d) => d.id === id);
export const tabOf = (id: string): DestTab | undefined => TABS.find((t) => walkNodes(t.items).some((x) => x.node.id === id));
/** The trail of labels down to a node, for a breadcrumb: SETTINGS / PROVIDERS / KEYS & LIMITS. */
export function trailOf(id: string): DestNode[] {
  for (const t of TABS) {
    const hit = walkNodes(t.items).find((x) => x.node.id === id);
    if (hit) return [...hit.parents, hit.node];
  }
  return [];
}
export const pathOf = (id: string): string => trailOf(id).map((d) => d.label).join(' / ');
/** Parents of a node, outermost first. */
export const parentsOf = (id: string): DestNode[] => trailOf(id).slice(0, -1);

/** Every view the registry can open has to be a real panel. Guarded by tests. */
export const VIEWS: string[] = [...new Set(ALL_DESTS.map((d) => d.view))];

/** Section ids App knows how to render, derived from nav.ts so the two can never drift apart. */
export const KNOWN_SECTIONS: string[] = ['chat', ...DESTS.flatMap((d) => d.sections.map((s) => s.id))];

/* ---------------------------------------------------------------------------------------------
 * Ordering. One function, used by the drawer, the command bar, the search results and the cosmos,
 * so the same place never appears in two different orders.
 * ------------------------------------------------------------------------------------------- */

export interface DestUse { n: number; at: number }
export type DestUsage = Record<string, DestUse>;

/** How long a visit keeps a destination near the top. After this it is back to the default order. */
export const RECENT_MS = 30 * 24 * 60 * 60 * 1000;

const fresh = (u: DestUse | undefined, now: number): boolean => !!u && u.n > 0 && now - u.at < RECENT_MS;

/**
 * Default order is the array order, which is the old header order. Places this person opened in the
 * last month come first, most opened first, most recent next. Siblings only: a node never leaves its
 * parent, and a tab never changes its place.
 */
export function orderedNodes(items: DestNode[], usage: DestUsage = {}, now = Date.now()): DestNode[] {
  const score = (d: DestNode): [number, number, number] => {
    const u = usage[d.id];
    return [fresh(u, now) ? 0 : 1, fresh(u, now) ? -(u as DestUse).n : 0, fresh(u, now) ? -(u as DestUse).at : 0];
  };
  return [...items]
    .map((d, i) => ({ d, i }))
    .sort((a, b) => {
      const sa = score(a.d);
      const sb = score(b.d);
      for (let k = 0; k < sa.length; k++) if (sa[k] !== sb[k]) return sa[k] - sb[k];
      return a.i - b.i;
    })
    .map((x) => x.d)
    .map((d) => (d.children?.length ? { ...d, children: orderedNodes(d.children, usage, now) } : d));
}

export interface OrderedTab extends DestTab { items: DestNode[] }

/** Tabs keep the header order; only what is inside them adapts. */
export function orderedTabs(usage: DestUsage = {}, now = Date.now()): OrderedTab[] {
  return TABS.map((t) => ({ ...t, items: orderedNodes(t.items, usage, now) }));
}

/** The whole tree flattened in display order, each entry carrying its breadcrumb. */
export interface DestRow { node: DestNode; depth: number; path: string }
export function flatRows(usage: DestUsage = {}, now = Date.now()): DestRow[] {
  const rows: DestRow[] = [];
  for (const tab of orderedTabs(usage, now)) {
    for (const { node, depth, parents } of walkNodes(tab.items, 2)) {
      rows.push({ node, depth, path: [tab.label, ...parents.map((p) => p.label)].join(' / ') });
    }
  }
  return rows;
}

export interface SearchHit { node: DestNode; path: string; depth: number }

/**
 * Search over the names people actually type, at every depth: a level-five item is one jump away.
 * An empty query returns nothing; the drawer shows the tree instead of a wall of results.
 */
export function searchDestinations(query: string, usage: DestUsage = {}, limit = 10): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: Array<{ hit: SearchHit; s: number; pos: number }> = [];
  flatRows(usage).forEach((row, pos) => {
    const label = row.node.label.toLowerCase();
    const aliases = row.node.aliases.join(' ').toLowerCase();
    const hint = row.node.hint.toLowerCase();
    const path = row.path.toLowerCase();
    let s = 0;
    if (label === q) s = 140;
    else if (label.startsWith(q)) s = 120;
    else if (aliases.includes(q)) s = 110;
    else if (label.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) s = 100;
    else if (label.includes(q)) s = 80;
    else if (words.every((w) => aliases.includes(w))) s = 60;
    else if (words.every((w) => hint.includes(w))) s = 40;
    else if (words.every((w) => path.includes(w))) s = 20;
    if (s > 0) scored.push({ hit: row, s, pos });
  });
  return scored.sort((a, b) => b.s - a.s || a.pos - b.pos).slice(0, limit).map((x) => x.hit);
}

/**
 * The moons a planet shows, in the one order. The default order is the planet's own list, untouched;
 * only the moons this person actually opened bubble up, most opened first. Nothing is ever dropped.
 */
export function moonsFor(planetId: string, fallback: string[], usage: DestUsage = {}, now = Date.now()): string[] {
  const used = ALL_DESTS.filter((d) => d.planet === planetId && d.moon && fresh(usage[d.id], now));
  const bubbled = orderedNodes(used, usage, now).map((d) => d.moon as string);
  const seen = new Set(bubbled);
  return [...bubbled, ...fallback.filter((m) => !seen.has(m))];
}
