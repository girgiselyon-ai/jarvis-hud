import { planetsOf, ORDERS, type Planet, type PlanetFacts } from './planets';

/**
 * The one graph the mind is built from.
 *
 * Every body the user can see or open is a CosmoNode. The canvas draws the Level 2 galaxies, the
 * popup inspects whatever node it is given, and the six-level drill walks `childrenOf` down from a
 * galaxy. Nothing else invents its own copy of the structure, so a number on a planet and the same
 * number in the popup come from the same record.
 *
 * Rules this file keeps:
 *  - every node carries what a popup will need (depth, parent, kind, nerve channel, metrics, the
 *    domain that owns its actions, and the real record behind it), so a later step never has to ask
 *    the graph for more;
 *  - `known` is false when its source has not answered yet, so a body can say "reading" instead of
 *    showing a confident zero;
 *  - children are built on demand: levels 3-6 are never pre-spawned.
 */
export type CosmoKind =
  | 'core' | 'galaxy' | 'provider' | 'agent' | 'skill' | 'tool' | 'plugin' | 'connection'
  | 'project' | 'memory' | 'knowledge' | 'runner' | 'goal' | 'task' | 'approval'
  | 'incident' | 'setting' | 'parameter' | 'action';

export type CosmoDepth = 1 | 2 | 3 | 4 | 5 | 6;

export interface CosmoNode {
  id: string;
  name: string;
  sub: string;
  depth: CosmoDepth;
  parentId: string | null;
  kind: CosmoKind;
  /** The real traffic channel that feeds this node's nerve impulses ('' when nothing feeds it yet). */
  nerveChannel: string;
  metrics: Record<string, number | string>;
  /** The popup view that owns this node's actions, e.g. 'providers', 'projects', 'memory'. */
  actionDomain: string;
  /** The real record(s) behind the node. Never a placeholder. */
  entityPayload: unknown;
  /** Where the old interface kept the same thing, so a popup can still open the full screen. */
  place?: string;
  /** The old interface's node id (e.g. 'sys:brain'), so a popup can jump straight to the view that already exists. */
  nodeId?: string;
  /** False while the node's source has not answered: the body says reading, not zero. */
  known: boolean;
}

export interface CosmosFacts extends PlanetFacts {
  tasks?: unknown[];
}

export interface Cosmos {
  core: CosmoNode;
  galaxies: CosmoNode[];
  byId: Map<string, CosmoNode>;
  /** Level 3 and below, built from the galaxy's own record the moment it is asked for. */
  childrenOf: (id: string) => CosmoNode[];
}

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** Which galaxy each planet is, and what the popup calls it. One row per galaxy, in orbit order. */
const GALAXY: Record<string, { kind: CosmoKind; domain: string; nerve: string; place: string }> = {
  providers: { kind: 'provider', domain: 'providers', nerve: 'provider', place: 'settings/providers' },
  agents: { kind: 'agent', domain: 'agents', nerve: 'agent', place: 'library/helpers' },
  tools: { kind: 'tool', domain: 'tools', nerve: 'tool', place: 'library/tools' },
  projects: { kind: 'project', domain: 'projects', nerve: 'project', place: 'work/projects' },
  files: { kind: 'connection', domain: 'knowledge', nerve: 'drive', place: 'library/files' },
  devices: { kind: 'connection', domain: 'settings', nerve: 'device', place: 'settings/companion' },
  memory: { kind: 'memory', domain: 'memory', nerve: 'memory', place: 'library/memory' },
  governance: { kind: 'approval', domain: 'security', nerve: 'approval', place: 'work/pr' },
};

const knownOf = (f: CosmosFacts, id: string): boolean => (f.loaded ? f.loaded[id] === true : true);

export function buildCosmos(facts: CosmosFacts = {}): Cosmos {
  const planets = planetsOf(facts, false);
  const byId = new Map<string, CosmoNode>();
  const core: CosmoNode = {
    id: 'core',
    name: 'JARVIS',
    sub: 'the mind itself',
    depth: 1,
    parentId: null,
    kind: 'core',
    nerveChannel: 'chat',
    metrics: { galaxies: ORDERS.length },
    actionDomain: 'chat',
    entityPayload: { brain: (facts.providers ?? []).find((p: any) => p?.state === 'ready')?.id ?? null },
    known: true,
  };
  byId.set(core.id, core);

  const galaxies: CosmoNode[] = planets.map((p) => {
    const g = GALAXY[p.id] ?? { kind: 'galaxy' as CosmoKind, domain: p.id, nerve: p.id, place: p.place };
    const node: CosmoNode = {
      id: p.id,
      name: p.name,
      sub: p.sub,
      depth: 2,
      parentId: core.id,
      kind: g.kind,
      nerveChannel: g.nerve,
      metrics: {
        count: p.count,
        unit: p.unit,
        waiting: p.waiting,
        tone: p.tone,
        ...Object.fromEntries(p.rows.map(([k, v]) => [k.replace(/\s+/g, '_'), v])),
      },
      actionDomain: g.domain,
      nodeId: p.nodeId,
      // The planet summary plus the real records behind it, so the popup reads the same rows the
      // drill spawns children from and never has to ask the graph for more.
      entityPayload: { planet: p, records: recordsOf(p.id, facts) },
      place: p.place,
      known: knownOf(facts, p.id),
    };
    byId.set(node.id, node);
    return node;
  });

  // A node can be asked for by id alone, from a path the caller kept while a fresh paint replaced the
  // map. Rebuild just the chain it names, so the drill never goes blank under the user's cursor.
  const ensureNode = (id: string): CosmoNode | null => {
    const have = byId.get(id);
    if (have) return have;
    const parts = id.split('/');
    let cur = byId.get(parts[0]) ?? null;
    for (let i = 1; cur && i < parts.length; i++) {
      for (const k of childrenFrom(cur, facts)) byId.set(k.id, k);
      cur = byId.get(parts.slice(0, i + 1).join('/')) ?? null;
    }
    return cur ?? null;
  };

  const childrenOf = (id: string): CosmoNode[] => {
    const parent = ensureNode(id);
    if (!parent) return [];
    const kids = childrenFrom(parent, facts);
    for (const k of kids) byId.set(k.id, k);
    return kids;
  };

  return { core, galaxies, byId, childrenOf };
}

/** The planets the canvas draws, straight out of the graph. */
export function planetsFromGraph(cosmos: Cosmos): Planet[] {
  return cosmos.galaxies.map((g) => {
    const p = (g.entityPayload as { planet: Planet }).planet;
    return { ...p, known: g.known };
  });
}

/** A galaxy's real records: one list per kind it holds, straight from the app's own state. */
interface GalaxyRecord { id: string; kind: CosmoKind; name: string; sub: string; domain: string; nerve: string; item: unknown; metrics?: Record<string, number | string> }

function recordsOf(id: string, facts: CosmosFacts): GalaxyRecord[] {
  const rec = (item: any, kind: CosmoKind, name: unknown, sub: unknown, domain: string, nerve: string, metrics?: Record<string, number | string>): GalaxyRecord => ({
    id: String(item?.id ?? item?.name ?? ''),
    kind,
    name: String(name ?? item?.id ?? ''),
    sub: String(sub ?? ''),
    domain,
    nerve,
    item,
    metrics,
  });
  switch (id) {
    case 'providers':
      return arr(facts.providers).map((p: any) => rec(p, 'provider', p.label ?? p.id, p.state ?? '', 'providers', 'provider', { state: String(p.state ?? ''), ready: p.state === 'ready' ? 1 : 0 }));
    case 'agents':
      return arr(facts.agents).map((a: any) => rec(a, 'agent', a.name ?? a.id, a.status ?? '', 'agents', 'agent', { status: String(a.status ?? '') }));
    case 'tools':
      return [
        ...arr(facts.skills).map((s: any) => rec(s, 'skill', s.name ?? s.id, s.status ?? 'skill', 'tools', 'tool')),
        ...arr(facts.servers).map((s: any) => rec(s, 'tool', s.name ?? s.id, s.mode ?? 'server', 'tools', 'tool')),
        ...arr(facts.plugins).map((p: any) => rec(p, 'plugin', p.name ?? p.id, 'plugin', 'tools', 'tool')),
      ];
    case 'projects':
      return arr(facts.projects).map((p: any) => rec(p, 'project', p.name ?? p.id, p.status ?? '', 'projects', 'project'));
    case 'files':
      return arr(facts.driveFiles).map((f: any) => rec(f, 'knowledge', f.name ?? f.id, 'file', 'knowledge', 'drive'));
    case 'devices':
      return arr(facts.devices).map((d: any) => rec(d, 'connection', d.name ?? d.id, d.platform ?? 'device', 'settings', 'device'));
    case 'memory':
      return arr(facts.memory?.entries).map((m: any) => rec(m, 'memory', m.title ?? m.id, m.category ?? 'entry', 'memory', 'memory'));
    case 'governance':
      return [
        ...arr(facts.tasks).filter((t: any) => t?.status === 'waiting_approval').map((t: any) => rec(t, 'approval', String(t.goal ?? t.id).slice(0, 40), 'waiting', 'security', 'approval')),
        ...arr(facts.memory?.proposals).map((p: any) => rec(p, 'approval', String(p.title ?? p.id).slice(0, 40), 'memory proposal', 'memory', 'approval')),
      ];
    default:
      return [];
  }
}

const FIELD_CAP = 12;

/** The record's own fields, as nodes. Only what the record really holds: nothing is invented to fill a level. */
function fieldsOf(parent: CosmoNode): CosmoNode[] {
  if (parent.depth >= 6) return [];
  const item = parent.entityPayload as any;
  if (!item || typeof item !== 'object') return [];
  const entries: Array<[string, unknown]> = Array.isArray(item)
    ? item.map((v, i) => [String(i), v] as [string, unknown])
    : Object.entries(item);
  const structural = entries.filter(([, v]) => v !== null && typeof v === 'object');
  const scalars = entries.filter(([, v]) => v === null || typeof v !== 'object');
  // Parts first, then the record's own values: a provider's health and policy come before its state,
  // but its state is a fact too, and dropping it would hide the one thing he looks at.
  const chosen = [...structural, ...scalars].slice(0, FIELD_CAP);
  const kind: CosmoKind = structural.length ? 'parameter' : parent.depth >= 5 ? 'action' : 'parameter';
  return chosen.map(([k, v]) => {
    const isArr = Array.isArray(v);
    const name = String(k).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().slice(0, 40);
    return {
      id: `${parent.id}/${k}`,
      name,
      sub: v === null ? 'empty' : isArr ? `${(v as unknown[]).length} inside` : typeof v === 'object' ? 'a record' : 'a value',
      depth: Math.min(6, parent.depth + 1) as CosmoDepth,
      parentId: parent.id,
      kind: isArr || (v && typeof v === 'object') ? 'parameter' : kind,
      nerveChannel: parent.nerveChannel,
      metrics: (isArr
        ? { items: (v as unknown[]).length }
        : v && typeof v === 'object'
          ? { fields: Object.keys(v as object).length }
          : { value: String(v).slice(0, 40) }) as Record<string, string | number>,
      actionDomain: parent.actionDomain,
      entityPayload: v,
      known: parent.known,
    };
  });
}

function childrenFrom(parent: CosmoNode, facts: CosmosFacts): CosmoNode[] {
  if (parent.depth >= 3) return fieldsOf(parent);
  return recordsOf(parent.id, facts).map((r) => ({
    id: `${parent.id}/${r.id}`,
    name: r.name,
    sub: r.sub,
    depth: 3,
    parentId: parent.id,
    kind: r.kind,
    nerveChannel: r.nerve,
    metrics: r.metrics ?? {},
    actionDomain: r.domain,
    entityPayload: r.item,
    known: parent.known,
  }));
}
