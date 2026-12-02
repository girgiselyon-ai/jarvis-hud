import crypto from 'node:crypto';
import { brainAudit, masterKey, openSecret } from './brain.js';
import { parseReportedUsage, recordUsage, type ReportedUsage } from './usage.js';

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

export const fingerprint = (provider: string, model: string, sensitivity: string, prompt: string): string =>
  crypto.createHash('sha256').update(JSON.stringify([provider, model, sensitivity, prompt])).digest('hex');

const dayKey = () => new Date().toISOString().slice(0, 10);
const monthKey = () => new Date().toISOString().slice(0, 7);

async function spent(db: any, provider: string | null): Promise<{ day: number; month: number }> {
  const rows: Doc[] = await db
    .collection('net_budget')
    .find({ status: { $in: ['reserved', 'settled'] }, month: monthKey(), ...(provider ? { provider } : {}) })
    .toArray();
  const t = dayKey();
  return {
    day: rows.filter((r) => r.day === t).reduce((a, r) => a + (r.usd ?? 0), 0),
    month: rows.reduce((a, r) => a + (r.usd ?? 0), 0),
  };
}

export const estimateUsd = (mode: string, pricingKnown: boolean, prompt: string): number =>
  mode === 'mock' ? 0 : pricingKnown ? Math.round((prompt.length / 4 / 1000) * 0.002 * 10000) / 10000 + 0.002 : 0.05;

interface Request {
  provider: string;
  model?: string;
  sensitivity: string;
  prompt: string;
  approvalId?: string;
}

/** Full pipeline: policy, DLP, budget reserve, approval, execute, settle. */
export async function dispatch(db: any, r: Request): Promise<Doc> {
  const deny = async (reason: string, extra: Doc = {}): Promise<Doc> => {
    await brainAudit(db, 'dispatch_denied', r.provider, reason);
    return { status: 'denied', reason, ...extra };
  };
  const ad = ADAPTERS[r.provider];
  if (!ad) return deny('unknown provider');
  if (!SENS.includes(r.sensitivity)) return deny('unknown sensitivity');
  if (!r.prompt || r.prompt.length > 8000) return deny('prompt empty or too long');
  const [gl, pol, cred] = await Promise.all([
    db.collection('net_policy').findOne({ _id: 'global' }),
    db.collection('net_policy').findOne({ _id: r.provider }),
    db.collection('net_credentials').findOne({ _id: r.provider }),
  ]);
  const mock = pol?.mode === 'mock';
  if (gl?.killSwitch?.active) return deny('kill switch active');
  if (!mock && gl?.networkEnabled !== true) return deny('network disabled');
  if (!pol?.enabled) return deny('provider disabled');
  if (!mock && !cred) return deny('no credential');
  if (!mock && cred.status === 'failed') return deny('credential failed verification');
  if (!mock && ad.kind === 'none') return deny('no real adapter for this provider yet; use MOCK');
  if (SENS.indexOf(r.sensitivity) > SENS.indexOf(pol.maxSensitivityAllowed ?? 'internal')) return deny('sensitivity above provider limit');
  if (!mock && !pol.privacyPolicyAccepted) return deny('privacy policy not reviewed');
  const model = (r.model || (Array.isArray(pol.allowedModels) && pol.allowedModels[0]) || ad.model).slice(0, 80);
  if (Array.isArray(pol.allowedModels) && pol.allowedModels.length && !pol.allowedModels.includes(model)) return deny('model not allowed');
  const d = dlp(r.prompt);
  if (!d.clean) return deny(`DLP blocked: ${d.findings.join(', ')}`, { findings: d.findings });

  const fp = fingerprint(r.provider, model, r.sensitivity, r.prompt);
  const est = estimateUsd(pol.mode ?? 'real', pol.pricingKnown === true, r.prompt);
  const needsApproval = !mock && (gl?.paidExecutionRequiresApproval !== false) && (est > (gl?.approvalThresholdUsd ?? 0.5) || pol.pricingKnown !== true);
  const appr = db.collection('net_approvals');
  if (needsApproval) {
    const rec: Doc | null = r.approvalId ? await appr.findOne({ _id: r.approvalId }) : null;
    if (!rec || rec.fingerprint !== fp || rec.status !== 'approved' || new Date(rec.expiresAt) < new Date()) {
      const id = crypto.randomUUID();
      await appr.insertOne({ _id: id, fingerprint: fp, provider: r.provider, model, sensitivity: r.sensitivity, estUsd: est, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 10 * 60000).toISOString() });
      await brainAudit(db, 'approval_requested', r.provider, `est $${est}`);
      return { status: 'approval_required', approvalId: id, fingerprint: fp, estUsd: est, provider: r.provider, model, reason: rec ? 'approval does not match this exact request, expired or already used' : 'paid or unpriced call needs your approval' };
    }
    const claimed = await appr.updateOne({ _id: rec._id, status: 'approved' }, { $set: { status: 'consumed', consumedAt: new Date().toISOString() } });
    if (!claimed.modifiedCount) return deny('approval already used');
  }

  // Budget: reserve before the call, settle after.
  const pSpent = await spent(db, r.provider);
  const lim = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  if (!mock) {
    // Per-provider limits: monthly is the hard stop (0 or unset blocks paid calls). Daily is an alert threshold only (the HUD flashes when it is crossed) and never blocks.
    if (pSpent.month + est > lim(pol.monthlySpendLimitUsd, 0)) return deny('provider budget exceeded (monthly limit)');
  }
  const resId = crypto.randomUUID();
  await db.collection('net_budget').insertOne({ _id: resId, provider: r.provider, day: dayKey(), month: monthKey(), usd: est, status: 'reserved', at: new Date().toISOString() });

  let text = '';
  let reported: ReportedUsage | null = null;
  try {
    if (mock) {
      text = `[MOCK ${ad.label}] Simulated reply, no real model was called. Prompt received (${r.prompt.length} chars).`;
    } else {
      const key = masterKey();
      if (!key) throw new Error('master key missing');
      const secret = openSecret(r.provider, cred, key);
      const ctl = new AbortController();
      const watch = setInterval(async () => {
        try {
          const g: Doc | null = await db.collection('net_policy').findOne({ _id: 'global' });
          if (g?.killSwitch?.active) ctl.abort();
        } catch {
          /* ignore */
        }
      }, 1000);
      const timer = setTimeout(() => ctl.abort(), 30000);
      try {
        const resp =
          ad.kind === 'anthropic'
            ? await fetch(ad.url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': secret, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: 800, messages: [{ role: 'user', content: r.prompt }] }) })
            : await fetch(ad.url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify({ model, max_tokens: 800, messages: [{ role: 'user', content: r.prompt }] }) });
        if (!resp.ok) throw new Error(`provider returned ${resp.status}`);
        const j: any = await resp.json();
        reported = parseReportedUsage(ad.kind, j);
        text = String(ad.kind === 'anthropic' ? j?.content?.[0]?.text ?? '' : j?.choices?.[0]?.message?.content ?? '').trim();
      } finally {
        clearInterval(watch);
        clearTimeout(timer);
      }
    }
  } catch (e: any) {
    await db.collection('net_budget').updateOne({ _id: resId }, { $set: { status: 'released', usd: 0 } });
    const aborted = e?.name === 'AbortError';
    await brainAudit(db, aborted ? 'dispatch_aborted' : 'dispatch_failed', r.provider, aborted ? 'kill switch or timeout' : String(e?.message ?? e));
    return { status: aborted ? 'aborted' : 'failed', reason: aborted ? 'aborted by kill switch or timeout' : String(e?.message ?? e).slice(0, 120) };
  }
  await db.collection('net_budget').updateOne({ _id: resId }, { $set: { status: 'settled', settledAt: new Date().toISOString() } });
  if (!mock && reported) await recordUsage(db, { provider: r.provider, account: `your ${ad.label} key${cred?.last4 ? ` ••${String(cred.last4)}` : ''}`, feature: 'CHAT', model, reported });
  await brainAudit(db, mock ? 'dispatch_mock' : 'dispatch_ok', r.provider, `${model} est $${mock ? 0 : est}`);
  return { status: 'ok', mock, provider: r.provider, model: mock ? `MOCK/${r.provider}` : model, text, costUsd: mock ? 0 : est, fingerprint: fp };
}

export async function decideApproval(db: any, id: string, fp: string, approve: boolean): Promise<Doc> {
  const appr = db.collection('net_approvals');
  const rec: Doc | null = await appr.findOne({ _id: id });
  if (!rec || rec.status !== 'pending') return { ok: false, error: 'approval not pending' };
  if (rec.fingerprint !== fp) return { ok: false, error: 'fingerprint mismatch' };
  if (new Date(rec.expiresAt) < new Date()) return { ok: false, error: 'approval expired' };
  await appr.updateOne({ _id: id }, { $set: { status: approve ? 'approved' : 'rejected', decidedAt: new Date().toISOString() } });
  await brainAudit(db, approve ? 'approval_granted' : 'approval_rejected', rec.provider, `est $${rec.estUsd}`);
  return { ok: true, status: approve ? 'approved' : 'rejected' };
}
