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
      // The planet summary plus the real records behind it, so the popup reads the same rows the
      // drill spawns children from and never has to ask the graph for more.
      entityPayload: { planet: p, records: recordsOf(p.id, facts) },
      place: p.place,
      known: knownOf(facts, p.id),
    };
    byId.set(node.id, node);
    return node;
  });

  const childrenOf = (id: string): CosmoNode[] => {
    const parent = byId.get(id);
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

function childrenFrom(parent: CosmoNode, facts: CosmosFacts): CosmoNode[] {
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
