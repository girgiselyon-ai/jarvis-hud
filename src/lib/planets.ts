/**
 * The eight planets: the way the cosmos is organised, not a decoration.
 * Every number here is read from what the app already holds; nothing is invented.
 * A planet with nothing in it says 0 and reads OFF, and a planet with something
 * waiting on the user carries that count so the dot on it means something.
 */
export type PlanetTone = 'live' | 'mock' | 'off' | 'draft' | 'wait';

export interface Planet {
  id: string;
  name: string;
  sub: string;
  count: number;
  unit: string;
  tone: PlanetTone;
  place: string;
  nodeId?: string;
  waiting: number;
  rows: Array<[string, string]>;
  /** False while the app has not read this planet's source yet: the body shows that instead of a confident 0. */
  known?: boolean;
}

export interface PlanetFacts {
  providers?: any[];
  agents?: any[];
  skills?: any[];
  servers?: any[];
  plugins?: any[];
  projects?: any[];
  driveConnected?: boolean;
  driveFiles?: any[];
  devices?: any[];
  memory?: any;
  waiting?: { drive?: number; device?: number; project?: number; memory?: number; pr?: number };
  /** Which sources have already answered. A planet not listed here is unknown, not zero. */
  loaded?: Record<string, boolean>;
}

export const ORDERS = ['providers', 'agents', 'tools', 'projects', 'files', 'devices', 'memory', 'governance'] as const;

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const has = (o: any, k: string): boolean => !!o && o[k] !== undefined && o[k] !== null;
const toneOf = (count: number, waiting: number): PlanetTone => (waiting > 0 ? 'wait' : count > 0 ? 'live' : 'off');

export function planetsOf(f: PlanetFacts = {}, known = true): Planet[] {
  const providers = arr(f.providers);
  const ready = providers.filter((p) => p?.state === 'ready');
  const agents = arr(f.agents);
  const skills = arr(f.skills);
  const servers = arr(f.servers);
  const plugins = arr(f.plugins);
  const projects = arr(f.projects);
  const files = arr(f.driveFiles);
  const devices = arr(f.devices);
  const entries = arr(f.memory?.entries);
  const w = f.waiting ?? {};
  const wait = {
    drive: Math.max(0, Number(w.drive) || 0),
    device: Math.max(0, Number(w.device) || 0),
    project: Math.max(0, Number(w.project) || 0),
    memory: Math.max(0, Number(w.memory) || 0),
    pr: Math.max(0, Number(w.pr) || 0),
  };
  const waitAll = wait.drive + wait.device + wait.project + wait.memory + wait.pr;

  const providersPlanet: Planet = {
    id: 'providers',
    name: 'PROVIDERS',
    sub: 'the brains that answer',
    count: ready.length,
    unit: `of ${providers.length} ready`,
    tone: toneOf(ready.length, 0),
    place: 'settings/providers',
    nodeId: 'sys:brain',
    waiting: 0,
    rows: [
      ['ready', `${ready.length} of ${providers.length}`],
      ['no key or failing', String(providers.filter((p) => p?.state === 'no_credential' || p?.state === 'credential_failed').length)],
      ['answering', ready.length ? ready.slice(0, 3).map((p) => String(p.label ?? p.id ?? 'provider')).join(', ') : 'none yet, enter a key'],
    ],
  };

  const agentsPlanet: Planet = {
    id: 'agents',
    name: 'AGENTS',
    sub: 'the workers you approved',
    count: agents.length,
    unit: agents.length === 1 ? 'approved agent' : 'approved agents',
    tone: toneOf(agents.length, 0),
    place: 'library/helpers',
    waiting: 0,
    rows: [
      ['total', String(agents.length)],
      ['approved', String(agents.filter((a) => a?.status === 'approved').length)],
      ['drafts', String(agents.filter((a) => a?.status === 'draft').length)],
    ],
  };

  const toolsPlanet: Planet = {
    id: 'tools',
    name: 'TOOLS',
    sub: 'skills and servers it may use',
    count: skills.length + servers.length,
    unit: skills.length + servers.length === 1 ? 'tool available' : 'tools available',
    tone: toneOf(skills.length + servers.length, 0),
    place: 'library/tools',
    nodeId: 'sys:plugins',
    waiting: 0,
    rows: [
      ['skills', String(skills.length)],
      ['mcp servers', `${servers.length} (${servers.filter((s) => s?.mode === 'live').length} live)`],
      ['library entries', String(plugins.length)],
      ['rule', 'nothing runs until you allow it'],
    ],
  };

  const projectsPlanet: Planet = {
    id: 'projects',
    name: 'PROJECTS',
    sub: 'what you are building',
    count: projects.length,
    unit: projects.length === 1 ? 'active project' : 'active projects',
    tone: toneOf(projects.length, wait.project),
    place: 'work/projects',
    waiting: wait.project,
    rows: [
      ['active', String(projects.length)],
      ['with a plan draft', String(projects.filter((p) => arr(p?.planDraft?.steps).length > 0).length)],
      ['waiting on you', String(wait.project)],
    ],
  };

  const filesPlanet: Planet = {
    id: 'files',
    name: 'FILES',
    sub: 'Drive and the vault',
    count: files.length,
    unit: f.driveConnected ? (files.length === 1 ? 'file in Drive' : 'files in Drive') : 'not connected',
    tone: toneOf(files.length, wait.drive),
    place: 'library/files',
    nodeId: 'sys:drive',
    waiting: wait.drive,
    rows: [
      ['Drive', f.driveConnected ? 'connected, JARVIS folder only' : 'not connected'],
      ['files listed', String(files.length)],
      ['waiting on you', String(wait.drive)],
    ],
  };

  const devicesPlanet: Planet = {
    id: 'devices',
    name: 'DEVICES',
    sub: 'your own machines',
    count: devices.length,
    unit: devices.length === 1 ? 'paired device' : 'paired devices',
    tone: toneOf(devices.length, wait.device),
    place: 'settings/companion',
    nodeId: 'sys:device',
    waiting: wait.device,
    rows: [
      ['paired', String(devices.length)],
      ['last seen', has(devices[0], 'lastSeen') ? String(devices[0].lastSeen) : 'never'],
      ['waiting on you', String(wait.device)],
      ['rule', 'every command needs your APPROVE of the exact payload'],
    ],
  };

  const memoryPlanet: Planet = {
    id: 'memory',
    name: 'MEMORY',
    sub: 'what it knows about you',
    count: entries.length,
    unit: entries.length === 1 ? 'saved entry' : 'saved entries',
    tone: toneOf(entries.length, wait.memory),
    place: 'library/memory',
    nodeId: 'sys:core',
    waiting: wait.memory,
    rows: [
      ['entries', String(entries.length)],
      ['personal', String(entries.filter((e) => e?.category === 'personal').length)],
      ['general', String(entries.filter((e) => e?.category === 'general').length)],
      ['proposals waiting', String(wait.memory)],
      ['rule', 'JARVIS proposes only, you approve'],
    ],
  };

  const governancePlanet: Planet = {
    id: 'governance',
    name: 'GOVERNANCE',
    sub: 'what waits for your word',
    count: waitAll,
    unit: waitAll === 1 ? 'approval waiting' : 'approvals waiting',
    tone: waitAll > 0 ? 'wait' : 'live',
    place: 'work/projects',
    nodeId: 'sys:approvals',
    waiting: waitAll,
    rows: [
      ['Drive writes', String(wait.drive)],
      ['device commands', String(wait.device)],
      ['projects and plans', String(wait.project)],
      ['memory writes', String(wait.memory)],
      ['pull requests', String(wait.pr)],
      ['rule', 'nothing outside runs until you press APPROVE'],
    ],
  };

  const knownOf = (id: string): boolean => (f.loaded ? f.loaded[id] === true : known);
  return [providersPlanet, agentsPlanet, toolsPlanet, projectsPlanet, filesPlanet, devicesPlanet, memoryPlanet, governancePlanet].map((p) => ({ ...p, known: knownOf(p.id) }));
}

/** Ring geometry: eight planets on one orbit, evenly spaced, the first at the top. */
/** Where a planet sits on its orbit. `phase` turns the whole system without moving the slots apart. */
export function orbitSlot(index: number, total = 8, phase = 0): { angle: number; x: number; y: number } {
  const angle = (360 / Math.max(1, total)) * index - 90 + phase * 360;
  const rad = (angle * Math.PI) / 180;
  // Radius leaves room for the body and its label to stay inside the stage at every angle.
  return { angle, x: 50 + 32 * Math.cos(rad), y: 50 + 32 * Math.sin(rad) };
}

/**
 * Real relationships between planets, drawn as the dense part of the web. Each pair is a link the
 * app actually has: a project holds files, an agent uses a provider, a tool and the memory; a device
 * and a project both raise approvals. Nothing here is decorative.
 */
export const RELATIONS: Array<[string, string]> = [
  ['projects', 'files'],
  ['projects', 'governance'],
  ['projects', 'agents'],
  ['agents', 'providers'],
  ['agents', 'tools'],
  ['agents', 'memory'],
  ['devices', 'governance'],
  ['files', 'memory'],
];
