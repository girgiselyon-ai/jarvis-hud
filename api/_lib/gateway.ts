import crypto from 'node:crypto';
import { brainAudit, masterKey, openSecret } from './brain.js';
import { parseReportedUsage, recordUsage, type ReportedUsage } from './usage.js';
import { FREE_PRICING_KNOWN, zeroCostCall } from './provider-records.js';
import { closeHold, reserveHold, spentMonthByAgent, countedFilter } from './budget.js';
import { agentCatalog, ceilingRefusal, findAgent } from './data/agent-catalog.js';
import { screenText } from './guard.js';
import { classifyFault, withRetry, MAX_ATTEMPTS } from './fault.js';
import { readPolicies, readGlobalPolicy } from './data/policy.js';
import { readApproval, createPendingApproval, claimApproval, decideApprovalRecord } from './data/approvals.js';

type Doc = Record<string, any>;

export const SENS = ['public', 'internal', 'confidential', 'highly_sensitive'];

interface Adapter {
  kind: 'openai' | 'anthropic' | 'none';
  url: string;
  model: string;
  label: string;
}
export const ADAPTERS: Record<string, Adapter> = {
  openai: { kind: 'openai', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', label: 'OpenAI' },
  gemini: { kind: 'openai', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.0-flash', label: 'Gemini' },
  groq: { kind: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-20b', label: 'Groq' },
  openrouter: { kind: 'openai', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini', label: 'OpenRouter' },
  anthropic: { kind: 'anthropic', url: 'https://api.anthropic.com/v1/messages', model: 'claude-3-5-haiku-latest', label: 'Anthropic' },
  manus: { kind: 'none', url: '', model: 'manus', label: 'Manus' },
};

const luhn = (digits: string): boolean => {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
};

/** Data-loss check. Blocks prompts that carry secrets or card numbers. */
export function dlp(text: string): { clean: boolean; findings: string[] } {
  const findings: string[] = [];
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) findings.push('private key');
  if (/\b(sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/.test(text)) findings.push('api key');
  if (/mongodb(\+srv)?:\/\/[^\s:]+:[^\s@]+@/i.test(text)) findings.push('database connection string');
  if (/\b(password|passcode|passwd|secret)\s*[:=]\s*\S{4,}/i.test(text)) findings.push('credential assignment');
  for (const m of text.match(/\b(?:\d[ -]?){13,19}\b/g) ?? []) {
    const d = m.replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) {
      findings.push('card number');
      break;
    }
  }
  return { clean: findings.length === 0, findings };
}

/** The fingerprint of one exact request. The amount is part of it on purpose: an approval covers the
 *  money it was shown with, so a price change or a different estimate makes the old approval void
 *  instead of silently authorising a larger call. */
export const fingerprint = (provider: string, model: string, sensitivity: string, prompt: string, estUsd: number): string =>
  crypto.createHash('sha256').update(JSON.stringify([provider, model, sensitivity, prompt, estUsd])).digest('hex');

const dayKey = () => new Date().toISOString().slice(0, 10);
const monthKey = () => new Date().toISOString().slice(0, 7);

export const estimateUsd = (pricingKnown: boolean, prompt: string): number =>
  pricingKnown ? Math.round((prompt.length / 4 / 1000) * 0.002 * 10000) / 10000 + 0.002 : 0.05;

interface Request {
  provider: string;
  model?: string;
  /** A level a caller already decided (R0-R4). It can only raise the screening result, never lower it. */
  riskLevel?: string;
  sensitivity: string;
  prompt: string;
  approvalId?: string;
  /** Which agent placed this call, when the caller knows it; recorded on the budget row. */
  agentId?: string;
}

/** The policy half of a provider call, split out so a second transport can pass the same gates.
 *
 *  dispatch = preflight + one-message call + settle (unchanged behaviour for every existing caller).
 *  chat     = preflight + its own transport (streaming, tools, vision) + settle.
 *
 *  One implementation of the rules, two transports. A second copy of this pipeline is how a path quietly
 *  stops enforcing a budget, which is exactly what chat did before this split.
 */
export type PreflightOk = {
  ok: true;
  provider: string;
  model: string;
  estUsd: number;
  fingerprint: string;
  /** The risk level the screened text carried, for the caller's success audit line. */
  risk: string;
  /** True when this provider is a known free tier: the only kind a cap fallback may move to. */
  free: boolean;
  cred: Doc | null;
  /** Close the hold and drop the in-flight row: 'settled' after a call that ran, 'released' after one that did not. */
  settle: (outcome: 'settled' | 'released') => Promise<void>;
};
export type PreflightResult = PreflightOk | { ok: false; denied: Doc } | { ok: false; approval: Doc };

export interface PreflightOptions {
  /**
   * Chat's inference call skips the per-call approval card: the monthly cap governs it.
   * THIS EXEMPTION COVERS THE INFERENCE CALL ONLY. Every tool call the model then makes keeps its own
   * approval gate exactly as before: anything that sends, deletes, publishes or spends still stops for the
   * owner. Turning this on also turns on the single-turn ceiling below.
   */
  skipApproval?: boolean;
  /** Machine-readable `code` on a refusal, so a caller can tell a cap from a fault. Off by default, because
   *  the return shapes every existing dispatch caller sees must not change. */
  withCodes?: boolean;
  /** Chat's transport reaches providers ADAPTERS does not know (registry customs) and the deployment env key
   *  (no stored credential). Those may run; every other gate still applies and the global cap still counts them. */
  allowUnconfigured?: boolean;
  /** Chat already screened the owner's message at the door. Re-screening the whole history would let a web
   *  page inside a tool result block the next turn. DLP still runs on the whole prompt. */
  screenInjection?: boolean;
  /** A free provider with no monthly limit configured must still run: a free tier is not a $0 budget. */
  allowFreeWithoutLimit?: boolean;
  /** Longest prompt this transport may send. dispatch's single-message call stays at 8000. */
  maxPromptChars?: number;
}

/** Chat's single-turn ceiling: one turn is one task, and over it the turn refuses rather than downgrading.
 *  $0.10 is about twice the worst case at today's estimates (an unpriced call is estimated at $0.05) and
 *  roughly fifty times a normal turn, so it never blocks real work but catches a runaway prompt or a
 *  misconfigured model. Override per deployment with net_policy global.chatTurnCapUsd. */
export const DEFAULT_CHAT_TURN_CAP_USD = 0.1;
/** "No provider cap configured". A finite number on purpose: reserveHold reads a non-finite limit as 0, which
 *  would turn "uncapped" into "blocked". The global monthly cap still governs these calls. */
export const NO_PROVIDER_CAP = Number.MAX_SAFE_INTEGER;

/** Everything committed this month, across every provider, from the same ledger the per-provider caps read.
 *  Media jobs keep their own spend rows and their own limits, so they are not counted here. */
export async function spentGlobalMonth(db: any, now: number = Date.now()): Promise<number> {
  const month = new Date(now).toISOString().slice(0, 7);
  const rows: Doc[] = await db.collection('net_budget').find({ ...countedFilter(now), month }).toArray();
  return rows.reduce((a, r) => a + (Number(r.usd) || 0), 0);
}

/** Policy, DLP, injection screen, approval, budget and the in-flight registry for one provider call. */
export async function preflight(db: any, r: Request, opt: PreflightOptions = {}): Promise<PreflightResult> {
  const deny = async (reason: string, extra: Doc = {}): Promise<PreflightResult> => {
    // A refusal carries its machine-readable code into the audit, so a budget block is never read as an error.
    await brainAudit(db, 'dispatch_denied', r.provider, reason, extra.code ? { code: String(extra.code) } : {});
    return { ok: false, denied: { status: 'denied', reason, ...extra } };
  };
  /** A code is only attached when the caller asked for one, so the shapes dispatch has always returned do not move. */
  const c = (code: string): Doc => (opt.withCodes ? { code } : {});
  const ad = ADAPTERS[r.provider];
  if (!ad && !opt.allowUnconfigured) return deny('unknown provider', c('unknown_provider'));
  if (!SENS.includes(r.sensitivity)) return deny('unknown sensitivity', c('bad_sensitivity'));
  if (!r.prompt || r.prompt.length > (opt.maxPromptChars ?? 8000)) return deny('prompt empty or too long', c('prompt_too_long'));
  // Policy and the stored key are read through the data layer: one registry, one written contract per record.
  const [{ global: gl, policy: pol }, cred] = await Promise.all([
    readPolicies(db, r.provider),
    db.collection('net_credentials').findOne({ _id: r.provider }),
  ]);
  // No policy row means the deployment env key or a registry custom: nothing is configured to cap it. Chat
  // may still use it, it is written to the ledger, and the global cap still applies to it.
  const unconfigured = !pol;
  const lenient = opt.allowUnconfigured === true;
  if (gl?.killSwitch?.active) return deny('kill switch active', c('kill_switch'));
  if (gl?.networkEnabled !== true) return deny('network disabled', c('network_disabled'));
  if (!pol?.enabled && !(lenient && unconfigured)) return deny('provider disabled', c('provider_disabled'));
  if (!cred && !(lenient && unconfigured)) return deny('no credential', c('no_credential'));
  if (cred && cred.status === 'failed') return deny('credential failed verification', c('credential_failed'));
  if (ad && ad.kind === 'none') return deny('no adapter for this provider: it is not a chat model', c('no_adapter'));
  if (pol && SENS.indexOf(r.sensitivity) > SENS.indexOf(pol.maxSensitivityAllowed ?? 'internal')) return deny('sensitivity above provider limit', c('sensitivity'));
  if (pol && !pol.privacyPolicyAccepted) return deny('privacy policy not reviewed', c('privacy_not_accepted'));
  const model = (r.model || (pol && Array.isArray(pol.allowedModels) ? pol.allowedModels[0] : '') || ad?.model || '').slice(0, 80);
  if (!model) return deny('no model to call', c('no_model'));
  if (pol && Array.isArray(pol.allowedModels) && pol.allowedModels.length && !pol.allowedModels.includes(model)) return deny('model not allowed', c('model_not_allowed'));
  const d = dlp(r.prompt);
  if (!d.clean) return deny(`DLP blocked: ${d.findings.join(', ')}`, { ...c('dlp_blocked'), findings: d.findings });
  // Text that tries to take over the agent is stopped here, before any provider sees it, and the reason is
  //  written down. The risk level the text carries travels with the audit line.
  const screen = screenText(r.prompt, r.riskLevel);
  if (opt.screenInjection !== false && screen.blocked) {
    await brainAudit(db, 'injection_blocked', r.provider, `${screen.score}/100 ${screen.hits.join(', ')}`);
    return deny(`injection guard: ${screen.hits.join(', ')}`, { ...c('injection_blocked'), score: screen.score, hits: screen.hits });
  }

  // pricingKnown: the stored record wins; with NO record the declared free-tier default applies,
  // so a fresh install never pauses free providers for an approval (mirrors the network overview read).
  const priced = pol ? pol.pricingKnown === true : FREE_PRICING_KNOWN.has(r.provider);
  // A call PROVEN to be zero-cost records $0: it spends nothing, so it must not consume a dollar cap either.
  const zeroCost = zeroCostCall(r.provider, model);
  const est = zeroCost ? 0 : estimateUsd(priced, r.prompt);
  const fp = fingerprint(r.provider, model, r.sensitivity, r.prompt, est);
  const free = FREE_PRICING_KNOWN.has(r.provider);
  // Chat's single-turn ceiling. Over it the turn refuses; it never moves to a cheaper model on its own.
  if (opt.skipApproval) {
    const turnCap = Number(gl?.chatTurnCapUsd ?? DEFAULT_CHAT_TURN_CAP_USD);
    if (Number.isFinite(turnCap) && turnCap > 0 && est > turnCap) {
      return deny(`this single reply would cost about $${est.toFixed(4)}, over the $${turnCap.toFixed(2)} per-turn ceiling`, c('call_cap'));
    }
  }
  const needsApproval = (gl?.paidExecutionRequiresApproval !== false) && (est > (gl?.approvalThresholdUsd ?? 0.5) || !priced);
  if (needsApproval && !opt.skipApproval) {
    const rec: Doc | null = r.approvalId ? await readApproval(db, r.approvalId) : null;
    // Who may say yes: only the owner. An approval decided by anything else (the gateway itself, a model,
    //  an agent) is not an approval, and the caller that runs the work is never the one that approves it.
    const decidedByOwner = rec?.decidedBy === 'owner';
    if (!rec || rec.fingerprint !== fp || rec.status !== 'approved' || !decidedByOwner || new Date(rec.expiresAt) < new Date()) {
      const id = await createPendingApproval(db, { fingerprint: fp, provider: r.provider, model, sensitivity: r.sensitivity, estUsd: est });
      await brainAudit(db, 'approval_requested', r.provider, `est $${est}`);
      return { ok: false, approval: { status: 'approval_required', approvalId: id, fingerprint: fp, estUsd: est, provider: r.provider, model, reason: rec ? 'approval does not match this exact request, expired or already used' : 'paid or unpriced call needs your approval' } };
    }
    if (!(await claimApproval(db, rec._id))) return deny('approval already used', c('approval_used'));
  }

  // The agent's own monthly ceiling binds here, at the reservation, beside the provider limit: an attributed
  //  call that would take the agent over its cap is refused before it runs, the same shape as a provider block.
  if (r.agentId) {
    const cat = findAgent(await agentCatalog(db), r.agentId);
    if (cat) {
      const no = ceilingRefusal(cat, { runUsd: est, spentMonthUsd: await spentMonthByAgent(db, cat.id) });
      if (no) return deny(no.reason, { code: no.code });
    }
  }
  // Global monthly cap: every provider's committed spend against one ceiling, chat included.
  // The global DAILY limit stays an alert only (Elyon's rule: a daily guard warns, it never stops work).
  // Only a call PROVEN to be zero-cost may skip this check, and it cannot consume the cap anyway because it
  // records $0. Everything else is checked whatever its estimate: a one-cent reply is still a paid reply, and
  // an exemption for "small" calls is how the cap was bypassed by every ordinary turn.
  if (!zeroCost) {
    const globalLimit = Number(gl?.globalMonthlyLimitUsd ?? 0);
    if (Number.isFinite(globalLimit) && globalLimit > 0) {
      const used = await spentGlobalMonth(db);
      if (used + est > globalLimit) return deny(`the global monthly cap is used up ($${used.toFixed(4)} of $${globalLimit.toFixed(2)})`, c('global_budget_exhausted'));
    }
  }
  const lim = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  // Per-provider limits: monthly is the hard stop (0 or unset blocks paid calls). Daily is an alert threshold only.
  // A free tier or an unconfigured provider has no configured cap: it still writes its spend to the ledger.
  let limitUsd = lim(pol?.monthlySpendLimitUsd, 0);
  if ((opt.allowFreeWithoutLimit && free && limitUsd <= 0) || (lenient && unconfigured)) limitUsd = NO_PROVIDER_CAP;
  const held = await reserveHold(db, { provider: r.provider, usd: est, limitUsd, agentId: r.agentId });
  if (!held.ok) return deny(held.reason, { code: held.code });
  const resId = held.id;
  // In-flight registry: the kill switch and the panel can see what is running right now, across instances.
  // An entry carries its own expiry, so a process that dies mid-call leaves nothing stuck.
  const activeId = crypto.randomUUID();
  try {
    await db.collection('net_active').insertOne({ _id: activeId, provider: r.provider, at: new Date().toISOString(), expiresAt: new Date(Date.now() + 90000).toISOString() });
  } catch {
    /* the registry must never block a call */
  }
  const settle = async (outcome: 'settled' | 'released'): Promise<void> => {
    try {
      await db.collection('net_active').deleteOne({ _id: activeId });
    } catch {
      /* the expiry clears it */
    }
    await closeHold(db, resId, outcome);
  };
  return { ok: true, provider: r.provider, model, estUsd: est, fingerprint: fp, risk: screen.risk, free, cred, settle };
}

/** Full pipeline: policy, DLP, budget reserve, approval, execute, settle. */
export async function dispatch(db: any, r: Request): Promise<Doc> {
  const pre = await preflight(db, r);
  if (!pre.ok) return 'denied' in pre ? pre.denied : pre.approval;
  const ad = ADAPTERS[r.provider]!;
  const { model, estUsd: est, fingerprint: fp, risk, cred, settle } = pre;

  let text = '';
  let reported: ReportedUsage | null = null;
  try {
    {
      const key = masterKey();
      if (!key) throw new Error('master key missing');
      const secret = openSecret(r.provider, cred!, key);
      const ctl = new AbortController();
      const watch = setInterval(async () => {
        try {
          const g = await readGlobalPolicy(db);
          if (g?.killSwitch?.active) ctl.abort();
        } catch {
          /* ignore */
        }
      }, 1000);
      const timer = setTimeout(() => ctl.abort(), 30000);
      try {
        // Bounded self-healing: a rate limit, a dropped connection or a provider 5xx gets at most three tries
        // with the 369 backoff. A bad key, a bad request or a kill-switch abort stops on the first one.
        const out = await withRetry<string>(async () => {
          const resp =
            ad.kind === 'anthropic'
              ? await fetch(ad.url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': secret, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: 4000, messages: [{ role: 'user', content: r.prompt }] }) })
              : await fetch(ad.url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ model, max_tokens: 4000, messages: [{ role: 'user', content: r.prompt }] }) });
          if (!resp.ok) throw new Error(`provider returned ${resp.status}`);
          const j: any = await resp.json();
          reported = parseReportedUsage(ad.kind, j);
          return String(ad.kind === 'anthropic' ? j?.content?.[0]?.text ?? '' : j?.choices?.[0]?.message?.content ?? '').trim();
        }, {
          maxAttempts: MAX_ATTEMPTS,
          shouldStop: async () => {
            const g = await readGlobalPolicy(db);
            return !!g?.killSwitch?.active;
          },
          onAttempt: async (fault, attempt) => {
            await brainAudit(db, 'dispatch_retry', r.provider, `attempt ${attempt} ${fault.code}`);
          },
        });
        if (!out.ok) throw Object.assign(new Error(out.fault.message || 'provider call failed'), { faultCode: out.fault.code });
        text = out.value ?? '';
      } finally {
        clearInterval(watch);
        clearTimeout(timer);
      }
    }
  } catch (e: any) {
    await settle('released');
    const fault = classifyFault(e);
    const aborted = fault.code === 'aborted';
    await brainAudit(db, aborted ? 'dispatch_aborted' : 'dispatch_failed', r.provider, aborted ? 'kill switch or timeout' : `${fault.code}: ${fault.message}`, { code: fault.code });
    return { status: aborted ? 'aborted' : 'failed', code: fault.code, retryable: fault.retryable, reason: aborted ? 'aborted by kill switch or timeout' : String(e?.message ?? e).slice(0, 120) };
  }
  await settle('settled');
  if (reported) await recordUsage(db, { provider: r.provider, account: `your ${ad.label} key${cred?.last4 ? ` ••${String(cred.last4)}` : ''}`, feature: 'CHAT', model, reported });
  await brainAudit(db, 'dispatch_ok', r.provider, `${model} est $${est} risk ${risk}`);
  return { status: 'ok', provider: r.provider, model, text, costUsd: est, fingerprint: fp };
}

export async function decideApproval(db: any, id: string, fp: string, approve: boolean, by = 'owner'): Promise<Doc> {
  const rec: Doc | null = await readApproval(db, id);
  if (!rec || rec.status !== 'pending') return { ok: false, error: 'approval not pending' };
  if (rec.fingerprint !== fp) return { ok: false, error: 'fingerprint mismatch' };
  if (new Date(rec.expiresAt) < new Date()) return { ok: false, error: 'approval expired' };
  // The record says who decided. Only the owner's decision counts as approval later on.
  await decideApprovalRecord(db, id, approve, by);
  await brainAudit(db, approve ? 'approval_granted' : 'approval_rejected', rec.provider, `est $${rec.estUsd}`);
  return { ok: true, status: approve ? 'approved' : 'rejected' };
}
