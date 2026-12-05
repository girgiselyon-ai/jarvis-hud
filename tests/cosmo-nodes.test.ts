import { test } from 'node:test';
import assert from 'node:assert/strict';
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
