/**
 * The agent catalog: every roster agent declares, in one place, the highest risk it may reach and what it may
 * spend. Declared, not implied: an agent with no entry here cannot run.
 *
 * The risk scale is the one the injection guard already uses (guard.ts): R0 read, R1 a change inside JARVIS,
 * R2 a write to a connected account, R3 send or publish as the owner, R4 money, deletion or permissions.
 * The ceiling is a hard cap: an approval can never lift it. Defaults are R4 and $0 a month, so nothing that
 * works today breaks, and the owner lowers a ceiling himself.
 */
import { ROSTER } from '../../../src/lib/roster.js';
import { RISK_ORDER, type RiskLevel } from '../guard.js';
import { brainAudit } from '../brain.js';

type Doc = Record<string, any>;

export interface AgentCeiling { riskCeiling: RiskLevel; runBudgetUsd: number; monthlyBudgetUsd: number }
export interface CatalogAgent extends AgentCeiling { id: string; name: string; role: string }

/** R4 and $0 a month: the widest risk, no spend. Nothing that runs today is restricted by a default. */
export const DEFAULT_CEILING: AgentCeiling = Object.freeze({ riskCeiling: 'R4' as RiskLevel, runBudgetUsd: 0.1, monthlyBudgetUsd: 0 });

const idx = (l: string): number => RISK_ORDER.indexOf(l as RiskLevel);
export const isRiskLevel = (v: unknown): v is RiskLevel => RISK_ORDER.includes(String(v) as RiskLevel);

/** What a declared action may touch, in the same scale. */
export const ACTION_RISK: Record<string, RiskLevel> = { search: 'R0', fetch: 'R0', finish: 'R0', write: 'R1', mcp: 'R2' };
export const riskOfAction = (action: string): RiskLevel => ACTION_RISK[String(action)] ?? 'R4';

/** The two built-in runner agents, declared beside the roster so no agent can run without a ceiling. */
export const BUILTIN_RUNNERS: ReadonlyArray<{ id: string; name: string; role: string }> = [
  { id: 'builtin-researcher', name: 'Web researcher', role: 'the default research runner' },
  { id: 'builtin-builder', name: 'Project builder', role: 'the default build runner' },
];

/** The catalog as declared, before any per-agent change the owner made. */
export function catalogDefaults(): CatalogAgent[] {
  return [...ROSTER.map((a) => ({ id: a.id, name: a.name, role: a.role })), ...BUILTIN_RUNNERS].map((a) => ({ ...a, ...DEFAULT_CEILING }));
}

/** A stored change wins field by field, and a value outside the scale is ignored rather than trusted. */
export function mergeCeiling(base: CatalogAgent, stored: Doc | null | undefined): CatalogAgent {
  if (!stored) return base;
  const risk = isRiskLevel(stored.riskCeiling) ? (stored.riskCeiling as RiskLevel) : base.riskCeiling;
  const run = Number.isFinite(Number(stored.runBudgetUsd)) && Number(stored.runBudgetUsd) >= 0 ? Number(stored.runBudgetUsd) : base.runBudgetUsd;
  const month = Number.isFinite(Number(stored.monthlyBudgetUsd)) && Number(stored.monthlyBudgetUsd) >= 0 ? Number(stored.monthlyBudgetUsd) : base.monthlyBudgetUsd;
  return { ...base, riskCeiling: risk, runBudgetUsd: run, monthlyBudgetUsd: month };
}

const norm = (s: unknown): string => String(s ?? '').trim().toLowerCase();
export const findAgent = (agents: CatalogAgent[], nameOrId: string): CatalogAgent | null =>
  agents.find((a) => norm(a.id) === norm(nameOrId) || norm(a.name) === norm(nameOrId)) ?? null;

/** The catalog with the owner's stored changes applied. */
export async function agentCatalog(db: any): Promise<CatalogAgent[]> {
  const base = catalogDefaults();
  let stored: Doc[] = [];
  try { stored = await db.collection('agent_limits').find({}).toArray(); } catch { stored = []; }
  const byId = new Map(stored.map((s) => [norm(s._id), s]));
  return base.map((a) => mergeCeiling(a, byId.get(norm(a.id)) ?? null));
}

export type RefusalCode = 'agent_risk_ceiling' | 'agent_budget_run' | 'agent_budget_month';

/** Why an action would be refused, or null when the ceiling allows it. Pure: the caller records and refuses. */
export function ceilingRefusal(ceiling: AgentCeiling, action: { risk?: RiskLevel; runUsd?: number; spentMonthUsd?: number }): { code: RefusalCode; reason: string } | null {
  const risk = action.risk ?? 'R0';
  if (idx(risk) > idx(ceiling.riskCeiling)) {
    return { code: 'agent_risk_ceiling', reason: `risk ceiling is ${ceiling.riskCeiling} and this action is ${risk}` };
  }
  const runUsd = Math.max(0, Number(action.runUsd) || 0);
  if (runUsd > ceiling.runBudgetUsd) {
    return { code: 'agent_budget_run', reason: `per-run ceiling is $${ceiling.runBudgetUsd.toFixed(2)} and this run would spend $${runUsd.toFixed(2)}` };
  }
  const spent = Math.max(0, Number(action.spentMonthUsd) || 0);
  if (spent + runUsd > ceiling.monthlyBudgetUsd) {
    return { code: 'agent_budget_month', reason: `monthly ceiling is $${ceiling.monthlyBudgetUsd.toFixed(2)} and this agent has spent $${spent.toFixed(2)} this month` };
  }
  return null;
}

/** Refuse with the reason recorded the same way a provider block is: an audit row, then nothing runs. */
export async function checkAgentCeiling(db: any, agentName: string, action: { risk?: RiskLevel; runUsd?: number; spentMonthUsd?: number; what?: string }): Promise<Doc> {
  const agent = findAgent(await agentCatalog(db), agentName);
  if (!agent) {
    const reason = 'no ceiling is declared for this agent, so it cannot run';
    await brainAudit(db, 'agent_refused', String(agentName).slice(0, 60), reason, { code: 'agent_not_in_catalog' });
    return { ok: false, code: 'agent_not_in_catalog', reason };
  }
  const no = ceilingRefusal(agent, action);
  if (!no) return { ok: true, agent };
  await brainAudit(db, 'agent_refused', agent.id, `${no.reason}${action.what ? ` (${action.what})` : ''}`, { code: no.code });
  return { ok: false, code: no.code, reason: no.reason, agent };
}

/** The owner's control: lower a ceiling, or raise it. Every change is audited with the value it replaced. */
export async function setCeiling(db: any, nameOrId: string, patch: Doc): Promise<Doc> {
  const agents = await agentCatalog(db);
  const agent = findAgent(agents, nameOrId);
  if (!agent) return { ok: false, error: 'no such agent in the catalog' };
  const next = mergeCeiling(agent, { riskCeiling: patch.riskCeiling ?? agent.riskCeiling, runBudgetUsd: patch.runBudgetUsd ?? agent.runBudgetUsd, monthlyBudgetUsd: patch.monthlyBudgetUsd ?? agent.monthlyBudgetUsd });
  if (patch.riskCeiling !== undefined && !isRiskLevel(patch.riskCeiling)) return { ok: false, error: `risk ceiling must be one of ${RISK_ORDER.join(', ')}` };
  for (const k of ['runBudgetUsd', 'monthlyBudgetUsd']) {
    const v = patch[k];
    if (v !== undefined && (!Number.isFinite(Number(v)) || Number(v) < 0)) return { ok: false, error: `${k} must be a number >= 0` };
  }
  await db.collection('agent_limits').updateOne({ _id: agent.id }, { $set: { riskCeiling: next.riskCeiling, runBudgetUsd: next.runBudgetUsd, monthlyBudgetUsd: next.monthlyBudgetUsd, updatedAt: new Date().toISOString() } }, { upsert: true });
  await brainAudit(db, 'agent_ceiling_set', agent.id, `${agent.riskCeiling}/${agent.runBudgetUsd}/${agent.monthlyBudgetUsd} -> ${next.riskCeiling}/${next.runBudgetUsd}/${next.monthlyBudgetUsd}`);
  return { ok: true, agent: next };
}
