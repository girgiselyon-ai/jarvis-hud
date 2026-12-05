import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ORDERS, planetsOf } from '../src/lib/planets.ts';
import { buildCosmos, planetsFromGraph } from '../src/lib/cosmoNodes.ts';

const facts = {
  providers: [
    { id: 'gemini', label: 'Gemini', state: 'ready' },
    { id: 'anthropic', label: 'Anthropic', state: 'no_credential' },
  ],
  agents: [{ id: 'dev', name: 'Developer', status: 'approved' }],
  skills: [{ id: 's1', name: 'Web probe', status: 'approved' }],
  servers: [{ id: 'm1', name: 'Files MCP', mode: 'live' }],
  plugins: [{ id: 'p1', name: 'Notion' }],
  projects: [{ id: 'pr1', name: 'Testing Jarvis Mind', status: 'active' }],
  driveFiles: [{ id: 'f1', name: 'notes.md' }],
  devices: [{ id: 'd1', name: 'iPhone', platform: 'ios' }],
  memory: { entries: [{ id: 'm1', title: 'likes coffee', category: 'personal' }], proposals: [{ id: 'mp1', title: 'add a memory' }] },
  tasks: [{ id: 't1', goal: 'draft the quote', status: 'waiting_approval' }],
  loaded: { providers: true, agents: true, tools: true, projects: true, files: true, devices: true, memory: true, governance: true },
};

test('one core, eight galaxies, each at depth 2 under the core', () => {
  const c = buildCosmos(facts);
  assert.equal(c.core.depth, 1);
  assert.equal(c.core.parentId, null);
  assert.equal(c.core.kind, 'core');
  assert.equal(c.galaxies.length, 8);
  assert.deepEqual(c.galaxies.map((g) => g.id), [...ORDERS]);
  for (const g of c.galaxies) {
    assert.equal(g.depth, 2);
    assert.equal(g.parentId, 'core');
    assert.ok(g.name.length > 2);
    assert.ok(g.actionDomain.length > 0, `${g.id} says which view owns its actions`);
    assert.ok(g.nerveChannel.length > 0, `${g.id} says which real channel feeds it`);
    assert.equal(typeof g.metrics, 'object');
    assert.notEqual(g.entityPayload, undefined, `${g.id} carries its real record`);
  }
});

test('the canvas draws exactly the graph: same bodies, same order, same numbers', () => {
  const c = buildCosmos(facts);
  const drawn = planetsFromGraph(c);
  const direct = planetsOf(facts);
  assert.deepEqual(drawn.map((p) => p.id), [...ORDERS]);
  assert.deepEqual(drawn.map((p) => p.count), direct.map((p) => p.count));
  assert.deepEqual(drawn.map((p) => p.unit), direct.map((p) => p.unit));
  assert.deepEqual(drawn.map((p) => p.waiting), direct.map((p) => p.waiting));
});

test('a body whose source has not answered is unknown, not zero', () => {
  const c = buildCosmos({ ...facts, loaded: { providers: true } });
  const providers = c.galaxies.find((g) => g.id === 'providers')!;
  const agents = c.galaxies.find((g) => g.id === 'agents')!;
  assert.equal(providers.known, true);
  assert.equal(agents.known, false);
  assert.equal(planetsFromGraph(c).find((p) => p.id === 'agents')!.known, false);
});

test('levels 3 and below are built on demand, never pre-spawned', () => {
  const c = buildCosmos(facts);
  assert.equal(c.byId.size, 9, 'only the core and its eight galaxies exist up front');
  const providers = c.childrenOf('providers');
  assert.equal(providers.length, 2);
  for (const p of providers) {
    assert.equal(p.depth, 3);
    assert.equal(p.parentId, 'providers');
    assert.equal(p.kind, 'provider');
    assert.equal(p.actionDomain, 'providers');
    assert.ok(p.entityPayload, 'the provider record itself is the payload');
  }
  assert.equal(c.childrenOf('nothing-here').length, 0);
});

test('every galaxy can open its own entities with the right kinds', () => {
  const c = buildCosmos(facts);
  const kinds = (id: string) => c.childrenOf(id).map((n) => n.kind);
  assert.deepEqual(kinds('agents'), ['agent']);
  assert.deepEqual(kinds('tools'), ['skill', 'tool', 'plugin']);
  assert.deepEqual(kinds('projects'), ['project']);
  assert.deepEqual(kinds('files'), ['knowledge']);
  assert.deepEqual(kinds('devices'), ['connection']);
  assert.deepEqual(kinds('memory'), ['memory']);
  assert.deepEqual(kinds('governance'), ['approval', 'approval']);
});

test('a galaxy carries the real records the popup will list, not only its summary', () => {
  const cosmos = buildCosmos({
    providers: [{ id: 'openai', label: 'OpenAI', state: 'ready' }, { id: 'x', label: 'X', state: 'no_credential' }],
    agents: [{ id: 'a1', name: 'Helper', status: 'idle' }],
    projects: [{ id: 'p1', name: 'Alpha' }],
    driveFiles: [{ id: 'f1', name: 'notes.md' }],
    devices: [{ id: 'd1', name: 'Pixel' }],
    memory: { entries: [{ id: 'm1', title: 'A fact' }], proposals: [{ id: 'mp1', title: 'Proposal' }] },
    tasks: [{ id: 't1', goal: 'Ship it', status: 'waiting_approval' }, { id: 't2', goal: 'Done', status: 'done' }],
    loaded: { providers: true },
  });
  const providers = cosmos.byId.get('providers')!;
  const payload = providers.entityPayload as { planet: { count: number }; records: unknown[] };
  assert.equal(payload.planet.count, 1, 'the summary is still there');
  assert.equal(payload.records.length, 2, 'and every provider row is there too');
  assert.deepEqual(
    cosmos.childrenOf('providers').map((n) => n.entityPayload),
    payload.records.map((r: any) => r.item),
    'the drill spawns exactly the records the payload carries, never a second list',
  );
  assert.equal((cosmos.byId.get('governance')!.entityPayload as { records: unknown[] }).records.length, 2, 'one approval and one memory proposal, not the finished task');
  assert.equal((cosmos.byId.get('providers')!.entityPayload as { planet: { tone: string } }).planet.tone, 'live', 'the dot tone survives into the payload');
});

test('the six levels are all reachable through the graph, and every one is a real record', () => {
  const cosmos = buildCosmos({
    providers: [{ id: 'openai', label: 'OpenAI', state: 'ready', models: ['gpt-a', 'gpt-b'], usage: { today: 4, limit: 100 } }],
    loaded: { providers: true },
  });
  const galaxy = cosmos.byId.get('providers')!;
  assert.equal(galaxy.depth, 2, 'level 2 is the galaxy');
  assert.equal(galaxy.nodeId, 'sys:brain', 'the old view id is an explicit field, not buried in the payload');

  const entity = cosmos.childrenOf('providers')[0];
  assert.equal(entity.depth, 3, 'level 3 is the domain entity');
  assert.equal(entity.name, 'OpenAI');
  assert.equal(entity.nodeId, undefined, 'an entity does not pretend to be an old view');

  const l4 = cosmos.childrenOf(entity.id);
  assert.deepEqual(l4.map((n) => n.name).sort(), ['id', 'label', 'models', 'state', 'usage'], 'level 4 is the record’s own parts and values, nothing invented');
  const models = l4.find((n) => n.name === 'models')!;
  const l5 = cosmos.childrenOf(models.id);
  assert.equal(l5.length, 2, 'level 5 is what that part really holds');
  assert.equal(l5[0].entityPayload, 'gpt-a', 'an atomic detail is the value itself');
  const l6 = cosmos.childrenOf(l5[0].id);
  assert.equal(l6.length, 0, 'a value has nothing under it, so the drill stops instead of inventing a level');
  assert.ok(l5.every((n) => n.depth === 5 || n.depth === 6), 'depth follows the parent');
});

test('a flat record still drills into its own values, and the drill never goes past six', () => {
  const cosmos = buildCosmos({
    providers: [{ id: 'p', label: 'P', state: 'ready', latencyMs: 220, note: 'ok' }],
    loaded: { providers: true },
  });
  const entity = cosmos.childrenOf('providers')[0];
  const kids = cosmos.childrenOf(entity.id);
  assert.deepEqual(kids.map((n) => n.name).sort(), ['id', 'label', 'latency ms', 'note', 'state'], 'a flat record shows its own values, id and label included');
  assert.equal(kids.find((n) => n.name === 'latency ms')!.metrics.value, '220', 'the value is the real one');
  // Walk down as far as the graph goes and prove it stops at six.
  let node = kids[0];
  let guard = 0;
  while (node.depth < 6 && guard++ < 10) {
    const next = cosmos.childrenOf(node.id);
    if (!next.length) break;
    node = next[0];
  }
  assert.ok(node.depth <= 6, 'no node sits below level six');
  assert.equal(cosmos.childrenOf(node.id).length, 0, 'level six has no children');
});

test('the orbit drills the graph itself: on-demand children, a path, and Escape to step out', () => {
  const orbit = readFileSync(new URL('../src/components/PlanetOrbit.tsx', import.meta.url), 'utf8');
  const chart = readFileSync(new URL('../src/components/CosmosChart.tsx', import.meta.url), 'utf8');
  assert.ok(orbit.includes('childrenOf?: (id: string) => CosmoNode[]'), 'the orbit is handed the graph, not its own copy');
  assert.ok(orbit.includes('childrenOf(drillParent)'), 'children are asked for when the ring is drawn');
  assert.ok(!/useState<CosmoNode\[\]>\(\s*\[[^\]]/.test(orbit), 'no level is pre-spawned into state');
  assert.ok(orbit.includes("e.key !== 'Escape'") && orbit.includes('setPath((p) => p.slice(0, -1))'), 'Escape steps out one level');
  assert.ok(orbit.includes('setPath([])'), 'stepping out drops the path, so the children go with it');
  assert.ok(chart.includes('cosmosRef.current?.childrenOf(id)'), 'the canvas hands over the same graph it painted from');
  assert.ok(chart.includes('const g = buildCosmos(facts);'), 'one build per paint, shared by the canvas and the drill');
});

test('a node can be asked for by its id alone, even after a fresh paint rebuilt the graph', () => {
  const factsNow = {
    providers: [{ id: 'gemini', state: 'ready', policy: { enabled: true }, health: { ok24h: 3 } }],
    loaded: { providers: true },
  };
  const first = buildCosmos(factsNow);
  const entityId = first.childrenOf('providers')[0].id;   // the caller keeps this id in its path
  const fresh = buildCosmos(factsNow);                     // a new paint, a new map, nothing below level 2 in it
  assert.equal(fresh.byId.get(entityId), undefined, 'the fresh graph really does not hold it yet');
  const kids = fresh.childrenOf(entityId);
  assert.deepEqual(kids.map((n) => n.name).sort(), ['health', 'id', 'policy', 'state'], 'the record still answers, by id alone');
});
