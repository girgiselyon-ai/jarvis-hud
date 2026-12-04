/**
 * Per-agent indicators, computed from the records themselves: run rows and audit rows. Nothing is counted
 * alongside them, so a number can never drift from what actually happened. An agent that never ran shows
 * zeros and no last run.
 */
import { agentCatalog, type CatalogAgent } from './agent-catalog.js';

type Doc = Record<string, any>;

export interface AgentMetrics {
  id: string;
  name: string;
  runs: number;
  running: number;
  done: number;
  failed: number;
  stopped: number;
  steps: number;
  lastRunAt: string | null;
  refusals: number;
  lastRefusalAt: string | null;
  /** Share of finished runs that failed or were stopped. null before the first finished run. */
  failurePct: number | null;
}

const norm = (s: unknown): string => String(s ?? '').trim().toLowerCase();

/** Pure part: fold the run rows and the refusal audit rows of one agent into its indicators. */
export function metricsFor(agent: Pick<CatalogAgent, 'id' | 'name'>, runs: Doc[], audits: Doc[]): AgentMetrics {
  const names = new Set([norm(agent.id), norm(agent.name)]);
  const mine = runs.filter((r) => names.has(norm(r.agent)));
  const myRefusals = audits.filter((a) => names.has(norm(a.target)));
  const done = mine.filter((r) => String(r.status) === 'done').length;
  const failed = mine.filter((r) => String(r.status) === 'failed').length;
  const stopped = mine.filter((r) => String(r.status) === 'stopped').length;
  const running = mine.filter((r) => String(r.status) === 'running').length;
  const steps = mine.reduce((a, r) => a + (Array.isArray(r.steps) ? r.steps.length : 0), 0);
  const lastRunAt = mine.reduce<string | null>((a, r) => { const t = String(r.updatedAt ?? r.createdAt ?? ''); return t > (a ?? '') ? t : a; }, null);
  const lastRefusalAt = myRefusals.reduce<string | null>((a, x) => { const t = String(x.at ?? ''); return t > (a ?? '') ? t : a; }, null);
  const finished = done + failed + stopped;
  return {
    id: agent.id,
    name: agent.name,
    runs: mine.length,
    running,
    done,
    failed,
    stopped,
    steps,
    lastRunAt,
    refusals: myRefusals.length,
    lastRefusalAt,
    failurePct: finished ? Math.round(((failed + stopped) / finished) * 1000) / 10 : null,
  };
}

/** One row per catalog agent, from the newest run records and the refusal audit records. */
export async function agentMetrics(db: any, limit = 500): Promise<AgentMetrics[]> {
  const catalog = await agentCatalog(db);
  let runs: Doc[] = [];
  let audits: Doc[] = [];
  try {
    runs = await db.collection('runs').find({}).sort({ updatedAt: -1 }).limit(Math.min(2000, Math.max(1, limit))).toArray();
  } catch { runs = []; }
  try {
    audits = await db.collection('net_audit').find({ type: 'agent_refused' }).sort({ at: -1 }).limit(500).toArray();
  } catch { audits = []; }
  return catalog.map((a) => metricsFor(a, runs, audits));
}
