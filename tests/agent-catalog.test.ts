import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import {
  agentCatalog, catalogDefaults, ceilingRefusal, checkAgentCeiling, findAgent, isRiskLevel,
  mergeCeiling, riskOfAction, setCeiling, BUILTIN_RUNNERS, DEFAULT_CEILING,
} from '../api/_lib/data/agent-catalog.ts';
import { spentMonthByAgent } from '../api/_lib/budget.ts';
import { ROSTER } from '../src/lib/roster.ts';

test('every roster agent is declared, plus the two built-in runners', () => {
  const cat = catalogDefaults();
  assert.equal(cat.length, ROSTER.length + BUILTIN_RUNNERS.length);
  for (const a of ROSTER) assert.ok(findAgent(cat, a.name), `${a.name} missing`);
  assert.equal(cat.filter((a) => BUILTIN_RUNNERS.some((b) => b.id === a.id)).length, 2);
});

test('a default ceiling restricts nothing that runs today', () => {
  for (const a of catalogDefaults()) {
    assert.equal(a.riskCeiling, 'R4');
    assert.equal(a.runBudgetUsd, DEFAULT_CEILING.runBudgetUsd);
    assert.equal(a.monthlyBudgetUsd, 0);
    assert.equal(ceilingRefusal(a, { risk: 'R4', runUsd: 0, spentMonthUsd: 0 }), null);
  }
});

test('a stored change wins, and a value outside the scale is ignored', () => {
  const base = catalogDefaults()[0];
  assert.equal(mergeCeiling(base, { riskCeiling: 'R1', monthlyBudgetUsd: 5 }).riskCeiling, 'R1');
  assert.equal(mergeCeiling(base, { riskCeiling: 'R9' }).riskCeiling, 'R4');
  assert.equal(mergeCeiling(base, { monthlyBudgetUsd: -3 }).monthlyBudgetUsd, 0);
  assert.equal(isRiskLevel('R3'), true);
  assert.equal(isRiskLevel('r3'), false);
});

test('the risk of a declared action is read from the same scale', () => {
  assert.equal(riskOfAction('search'), 'R0');
  assert.equal(riskOfAction('write'), 'R1');
  assert.equal(riskOfAction('mcp'), 'R2');
  assert.equal(riskOfAction('something-new'), 'R4');
});

test('the ceiling refuses above the risk cap, over the run cap, and over the month cap', () => {
  const tight = { riskCeiling: 'R1' as const, runBudgetUsd: 0.05, monthlyBudgetUsd: 1 };
  assert.equal(ceilingRefusal(tight, { risk: 'R1', runUsd: 0.05, spentMonthUsd: 0.5 }), null);
  assert.equal(ceilingRefusal(tight, { risk: 'R2', runUsd: 0 })?.code, 'agent_risk_ceiling');
  assert.equal(ceilingRefusal(tight, { risk: 'R1', runUsd: 0.06 })?.code, 'agent_budget_run');
  assert.equal(ceilingRefusal(tight, { risk: 'R1', runUsd: 0, spentMonthUsd: 1.01 })?.code, 'agent_budget_month');
});

test('an agent with no declared ceiling is refused, with the reason written to the audit', async () => {
  const db = fakeDb();
  const r = await checkAgentCeiling(db, 'Nobody At All', { risk: 'R0' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'agent_not_in_catalog');
  const rows: any[] = await db.collection('net_audit').find({ type: 'agent_refused' }).toArray();
  assert.equal(rows.length, 1);
});

test('a refusal names the ceiling and the action in the audit record', async () => {
  const db = fakeDb();
  await setCeiling(db, 'developer', { riskCeiling: 'R1' });
  const r = await checkAgentCeiling(db, 'Developer', { risk: 'R2', what: 'Developer mcp' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'agent_risk_ceiling');
  const rows: any[] = await db.collection('net_audit').find({ type: 'agent_refused' }).toArray();
  assert.equal(rows.length, 1);
  assert.match(String(rows[0].detail), /risk ceiling is R1 and this action is R2/);
});

test('the owner can lower a ceiling, and the change is audited', async () => {
  const db = fakeDb();
  const set: any = await setCeiling(db, 'copywriter', { riskCeiling: 'R2', monthlyBudgetUsd: 2.5 });
  assert.equal(set.ok, true);
  const cat = await agentCatalog(db);
  const c = findAgent(cat, 'copywriter')!;
  assert.equal(c.riskCeiling, 'R2');
  assert.equal(c.monthlyBudgetUsd, 2.5);
  const audit: any[] = await db.collection('net_audit').find({ type: 'agent_ceiling_set' }).toArray();
  assert.equal(audit.length, 1);
});

test('a bad ceiling change is refused and nothing is stored', async () => {
  const db = fakeDb();
  assert.equal((await setCeiling(db, 'copywriter', { riskCeiling: 'R9' })).ok, false);
  assert.equal((await setCeiling(db, 'copywriter', { monthlyBudgetUsd: -1 })).ok, false);
  assert.equal((await setCeiling(db, 'not-an-agent', { riskCeiling: 'R1' })).ok, false);
  const cat = await agentCatalog(db);
  assert.equal(findAgent(cat, 'copywriter')!.riskCeiling, 'R4');
});

test('per-agent spend is measured from the budget records, only where the agent is recorded', async () => {
  const db = fakeDb();
  const month = new Date().toISOString().slice(0, 7);
  const day = new Date().toISOString().slice(0, 10);
  const at = new Date().toISOString();
  await db.collection('net_budget').insertOne({ _id: 'b1', provider: 'groq', day, month, usd: 0.02, status: 'settled', at, agentId: 'developer' });
  await db.collection('net_budget').insertOne({ _id: 'b2', provider: 'groq', day, month, usd: 0.03, status: 'settled', at, agentId: 'Developer' });
  await db.collection('net_budget').insertOne({ _id: 'b3', provider: 'groq', day, month, usd: 0.5, status: 'settled', at, agentId: 'copywriter' });
  await db.collection('net_budget').insertOne({ _id: 'b4', provider: 'groq', day, month, usd: 0.4, status: 'settled', at });
  await db.collection('net_budget').insertOne({ _id: 'b5', provider: 'groq', day, month, usd: 9, status: 'released', at, agentId: 'developer' });
  assert.equal(await spentMonthByAgent(db, 'developer'), 0.05);
  assert.equal(await spentMonthByAgent(db, 'copywriter'), 0.5);
  assert.equal(await spentMonthByAgent(db, 'nobody'), 0);
});
