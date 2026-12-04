/**
 * Stage 9: the multi-brain orchestrator. Every run gets a task type, and each step call walks an
 * ordered chain of brains: providers declared strong at that type first (in the user's ORDER),
 * then the rest of ORDER. The env-key Gemini/Groq chain stays the final fallback, so a run never
 * dies because no user key is saved. A user-keyed provider is called through the gateway dispatch,
 * so its budgets, DLP, kill switch and sensitivity rules apply unchanged. A provider that would
 * need an approval is SKIPPED with an audit note — a run never pauses mid-step to ask; paid work
 * still goes through chat, where the approval card appears.
 */
import { TASK_STRENGTHS, type TaskType } from './provider-records.js';
import { brainChain, brainAudit } from './brain.js';
import { dispatch } from './gateway.js';

export type ChatMsg = { role: string; content: string };
export type BrainOut =
  | { ok: true; text: string; model: string; provider: string }
  | { ok: false; error: string; retryAfter?: number; provider?: string };

/** The task type of a run: build runs are code work; research runs are classified from the goal text. */
export function runTaskType(mode: string, goal: string): TaskType {
  if (mode === 'build') return 'code';
  const t = String(goal ?? '').toLowerCase();
  if (/\b(write|draft|compose|essay|article|blog|caption|story|poem|speech|letter|tweet)\b|اكتب|مقال|خطاب|قصيدة/.test(t)) return 'writing';
  if (/\b(code|function|script|program|sql|regex|api|bug|debug|deploy|website)\b|كود|برمجة|موقع/.test(t)) return 'code';
  return 'analysis';
}

/**
 * Ordered brains for a task type: strength-matched providers first, preserving the user's ORDER,
 * then the rest of ORDER. Manus is never a chat candidate (its adapter is a runner, no chat call);
 * Groq is wherever the user placed it in ORDER and is the implicit last entry.
 */
export async function orchestratorChain(db: any, type: TaskType, exclude?: string): Promise<Array<{ id: string; strong: boolean }>> {
  const sel: Record<string, any> | null = await db.collection('net_policy').findOne({ _id: 'brain' });
  const chain = await brainChain(db, String(sel?.brain ?? 'groq'));
  const seen = new Set<string>();
  const strong: string[] = [];
  const rest: string[] = [];
  for (const raw of chain) {
    const id = String(raw);
    if (id === 'manus' || id === exclude || seen.has(id)) continue;
    seen.add(id);
    ((TASK_STRENGTHS[id] ?? []).includes(type) ? strong : rest).push(id);
  }
  return [...strong.map((id) => ({ id, strong: true })), ...rest.map((id) => ({ id, strong: false }))];
}

/**
 * One step call through the orchestrator: walk the chain; each saved-key candidate goes through the
 * gateway dispatch (kill switch, budgets, DLP, sensitivity unchanged); anything else falls through
 * to the env-chain fallback. Notes come back so the caller can attach the walk to the step record.
 */
export async function callOrchestrated(
  db: any,
  type: TaskType,
  msgs: ChatMsg[],
  envFallback: () => Promise<{ ok: true; text: string; model: string } | { ok: false; error: string; retryAfter?: number }>,
  exclude?: string,
  agentId?: string,
): Promise<BrainOut & { notes?: string[] }> {
  const chain = await orchestratorChain(db, type, exclude);
  const notes: string[] = [];
  for (const cand of chain) {
    const cred: Record<string, any> | null = await db.collection('net_credentials').findOne({ _id: cand.id });
    if (!cred?.ct || cred.status === 'failed') continue; // no saved key: the env fallback covers Gemini/Groq
    const prompt = msgs.map((m) => String(m.content ?? '')).join('\n---\n').slice(0, 7900);
    const r = await dispatch(db, { provider: cand.id, sensitivity: 'internal', prompt, agentId });
    if (r.status === 'ok') return { ok: true, text: String(r.text ?? ''), model: String(r.model ?? cand.id), provider: cand.id, notes };
    if (r.status === 'approval_required') {
      notes.push(`${cand.id}: needs approval, skipped`);
      await brainAudit(db, 'orchestrator_skip', cand.id, 'paid or unpriced call needs an approval; a run never pauses to ask, used the next brain');
      continue;
    }
    notes.push(`${cand.id}: ${r.status}${'reason' in r && r.reason ? ` (${String(r.reason).slice(0, 60)})` : ''}`);
  }
  // Stage 10: the quality layer excludes the author's brain — 'env-chain' excluded means no independent critic.
  if (exclude !== 'env-chain') {
    const base = await envFallback();
    if (!base.ok) return { ok: false, error: base.error, retryAfter: base.retryAfter, notes };
    return { ok: true, text: base.text, model: base.model, provider: 'env-chain', notes };
  }
  return { ok: false, error: 'no independent critic available', notes };
}
