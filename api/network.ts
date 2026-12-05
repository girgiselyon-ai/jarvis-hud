import { dlp } from './_lib/gateway.js';
import { seal as sealRecord, open as openSealed, knownKeys } from './_lib/seal.js';
import crypto from 'node:crypto';
import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { BRAINS, BRAIN_IDS, badRegistryUrl, geminiModels, geminiSearchModels, geminiServerKey, parseModelList, providerModels, isLocalHostName, localUrlError, normalizeLadder, slug } from './_lib/brain.js';
import { PROVIDERS_META } from './_lib/providers-meta.js';
import { manusVerify } from './_lib/manus.js';
import { checkUrl, isPrivateIp } from './_lib/research.js';
import { searchLadder } from './_lib/web.js';
import { providerRecords, FREE_PRICING_KNOWN } from './_lib/provider-records.js';
import { usageAlertsScan, usageAlertsOpen } from './_lib/usage-alerts.js';
import dns from 'node:dns/promises';
import net from 'node:net';
import { countedFilter } from './_lib/budget.js';
import { providerBlockReason } from './_lib/block-reason.js';
import { healthOfRows } from './_lib/health.js';
import { readRecentAudit } from './_lib/data/audit.js';

/** A provider URL is "local" when its host is on the user's own machine or LAN; the cloud can never reach it. */
async function detectLocal(raw: string): Promise<boolean> {
  try {
    const host = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (isLocalHostName(host)) return true;
    if (net.isIP(host)) return isPrivateIp(host);
    const ips = await dns.lookup(host, { all: true }).catch(() => [] as Array<{ address: string }>);
    return ips.length > 0 && ips.every((r) => isPrivateIp(r.address));
  } catch {
    return false;
  }
}

type Doc = Record<string, any>;

const PROVIDERS = [
  { id: 'gemini', name: 'Google Gemini', category: 'direct_llm', docs: 'https://ai.google.dev/gemini-api/docs/pricing', keyLink: 'https://aistudio.google.com/app/apikey', keyHow: 'Google AI Studio: sign in with your Google account, press "Create API key", copy it and paste it below. Free keys exist for text; image models need billing on the key.' },
  { id: 'anthropic', name: 'Anthropic Claude', category: 'direct_llm', docs: 'https://www.anthropic.com/pricing#api', keyLink: 'https://console.anthropic.com/settings/keys', keyHow: 'Anthropic Console: sign in, open Settings > API keys, press "Create Key", copy it and paste it below. Paid: the account needs credits.' },
  { id: 'openai', name: 'OpenAI', category: 'direct_llm', docs: 'https://openai.com/api/pricing/', keyLink: 'https://platform.openai.com/api-keys', keyHow: 'OpenAI Platform: sign in, open API keys, press "Create new secret key", copy it and paste it below. Paid: the account needs credits.' },
  { id: 'openrouter', name: 'OpenRouter', category: 'aggregator', docs: 'https://openrouter.ai/docs', keyLink: 'https://openrouter.ai/settings/keys', keyHow: 'OpenRouter: sign in, open Keys, press "Create Key", copy it and paste it below. One key reaches many models; some are free.' },
  { id: 'groq', name: 'Groq (secondary slot)', category: 'direct_llm', docs: 'https://console.groq.com/docs/rate-limits', keyLink: 'https://console.groq.com/keys', keyHow: 'Groq Console: sign in, open API Keys, press "Create API Key", copy it and paste it below. A free tier exists.' },
  { id: 'manus', name: 'Manus', category: 'agent_platform', docs: 'https://manus.im', keyLink: 'https://manus.im/app?show_settings=integrations&app_name=api', keyHow: 'Manus: sign in at manus.im, open Settings > Integrations > API, press "Create API Key", copy it right away (it is shown once) and paste it below. API access needs a Manus plan that includes it.' },
] as const;
const IDS: string[] = PROVIDERS.map((p) => p.id);
/** Image and search key rows: they share this credential store and appear in the KEYS & LIMITS tab, but they are not brains and never enter the brain ladder. Cloudflare stores "account_id:api_token" as one sealed secret. */
const KEY_ROWS = [
  { id: 'cloudflare', name: 'Cloudflare Workers AI (images)', category: 'image', docs: 'https://developers.cloudflare.com/workers-ai/platform/pricing/', keyLink: 'https://dash.cloudflare.com/profile/api-tokens', keyHow: 'Cloudflare dashboard: your Account ID sits on any Workers overview page; then open My Profile > API Tokens, press "Create Token" with Workers AI access, and enter it below as ACCOUNT_ID:API_TOKEN. Free: 10,000 neurons a day.' },
  { id: 'huggingface', name: 'Hugging Face (images)', category: 'image', docs: 'https://huggingface.co/docs/inference-providers/pricing', keyLink: 'https://huggingface.co/settings/tokens', keyHow: 'Hugging Face: sign in, open Settings > Access Tokens, press "Create new token", copy it and paste it below. The official page lists no free credits for free accounts.' },
  { id: 'tavily', name: 'Tavily (web search)', category: 'search', docs: 'https://docs.tavily.com/', keyLink: 'https://app.tavily.com/home', keyHow: 'Tavily: sign up at tavily.com, open your dashboard home, copy the API key shown there and paste it below. A free monthly tier exists.' },
];
const KEY_ROW_IDS: string[] = KEY_ROWS.map((r) => r.id);
const SENS = ['public', 'internal', 'confidential', 'highly_sensitive'];

const GLOBAL_DEFAULT = {
  networkEnabled: false,
  killSwitch: { active: false, at: null as string | null, reason: '' },
  globalDailyLimitUsd: 1,
  globalMonthlyLimitUsd: 10,
  maxProvidersPerRequest: 1,
  paidExecutionRequiresApproval: true,
  approvalThresholdUsd: 0.5,
  noSilentFallback: true,
};
const PROVIDER_DEFAULT = {
  enabled: false,
  allowAutomaticRouting: false,
  allowedModels: [] as string[],
  dailySpendLimitUsd: null as number | null, // null = no daily cap; monthly is the base limit
  monthlySpendLimitUsd: 0,
  maxSensitivityAllowed: 'internal',
  privacyPolicyAccepted: false,
  pricingKnown: false,
};

function masterKey(): Buffer | null {
  const raw = process.env.JARVIS_MASTER_KEY;
  if (!raw || raw.length < 32) return null;
  return crypto.scryptSync(raw, 'jarvis-net-v1', 32);
}

const newestKey = (key: Buffer): { version: number; key: Buffer } => knownKeys()[0] ?? { version: 1, key };

function seal(provider: string, secret: string, key: Buffer): { iv: string; tag: string; ct: string } {
  const k = newestKey(key);
  return sealRecord(provider, secret, k.key, k.version);
}

function open(provider: string, rec: Doc, key: Buffer): string {
  const keys = knownKeys();
  return openSealed(rec, provider, keys.length ? keys : [{ version: 1, key }]);
}

const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

async function audit(db: any, type: string, target: string, detail = ''): Promise<void> {
  const col = db.collection('net_audit');
  await col.insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
  const old = await col.find({}, { projection: { _id: 1 } }).sort({ at: -1 }).skip(5000).toArray();
  if (old.length) await col.deleteMany({ _id: { $in: old.map((d: any) => d._id) } });
}

export async function verifyKey(provider: string, secret: string, reg?: Doc | null): Promise<{ status: 'verified' | 'failed' | 'unverified'; note?: string }> {
  const get = async (url: string, headers: Record<string, string>): Promise<'verified' | 'failed'> => {
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      return r.ok ? 'verified' : 'failed';
    } catch {
      return 'failed';
    }
  };
  switch (provider) {
    case 'openai': return { status: await get('https://api.openai.com/v1/models', { Authorization: `Bearer ${secret}` }) };
    case 'groq': return { status: await get('https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${secret}` }) };
    case 'openrouter': return { status: await get('https://openrouter.ai/api/v1/auth/key', { Authorization: `Bearer ${secret}` }) };
    case 'anthropic': return { status: await get('https://api.anthropic.com/v1/models', { 'x-api-key': secret, 'anthropic-version': '2023-06-01' }) };
    case 'huggingface': return { status: await get('https://huggingface.co/api/whoami-v2', { Authorization: `Bearer ${secret}` }) };
    case 'cloudflare': {
      const m = /^([a-f0-9]{32}):(.+)$/.exec(secret);
      if (!m) return { status: 'failed', note: 'saved value is not ACCOUNT_ID:API_TOKEN' };
      // Diagnose which half failed: the token alone, or Workers AI on this account. We probe the
      // surface the app actually uses (Workers AI models list), not the broader account-token read
      // that a Workers-AI-scoped token is rightly denied. The documented list endpoint is
      // GET /client/v4/accounts/{id}/ai/models/search (plain /ai/models does not exist and 404s - that
      // bug made every good token report "rejected", live regression 2026-12-03).
      // On failure we surface Cloudflare's own error code/message so TEST names the real reason.
      const cfGet = async (url: string): Promise<{ ok: boolean; detail: string }> => {
        try {
          const r = await fetch(url, { headers: { Authorization: `Bearer ${m[2]}` }, signal: AbortSignal.timeout(8000) });
          if (r.ok) return { ok: true, detail: '' };
          const j: any = await r.json().catch(() => null);
          const e = Array.isArray(j?.errors) && j.errors.length ? j.errors[0] : null;
          const msg = e ? `${e.code ?? '?'}: ${String(e.message ?? '').slice(0, 120)}` : `HTTP ${r.status}`;
          return { ok: false, detail: msg };
        } catch {
          return { ok: false, detail: 'unreachable' };
        }
      };
      const tok = await cfGet('https://api.cloudflare.com/client/v4/user/tokens/verify');
      if (!tok.ok) return { status: 'failed', note: `the API token itself was rejected (revoked, mistyped, or it is a Global API Key - verify needs an API Token). Cloudflare: ${tok.detail}` };
      const ai = await cfGet(`https://api.cloudflare.com/client/v4/accounts/${m[1]}/ai/models/search?per_page=1`);
      return ai.ok
        ? { status: 'verified', note: 'token valid, Workers AI reachable on this account' }
        : { status: 'failed', note: `token is valid but Workers AI on this account rejected it. Cloudflare: ${ai.detail}. Fix: the token needs Account > Workers AI > Read+Edit permission on THIS account (docs require both), and the account id must be this account's.` };
    }
    case 'tavily': { try { const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` }, body: JSON.stringify({ query: 'ping', max_results: 1, search_depth: 'basic' }), signal: AbortSignal.timeout(8000) }); return { status: r.ok ? 'verified' : 'failed' }; } catch { return { status: 'failed' }; } }
    case 'gemini': return { status: await get('https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': secret }) };
    case 'manus': return { status: await manusVerify(secret), note: 'checked against the documented task.list endpoint' };
    default: return reg ? { status: await get(String(reg.baseUrl).replace(/\/+$/, '') + '/models', { Authorization: `Bearer ${secret}` }) } : { status: 'unverified' };
  }
}

export async function overview(db: any): Promise<Doc> {
  const [creds, pols, gl, auditRows] = await Promise.all([
    db.collection('net_credentials').find({}).toArray(),
    db.collection('net_policy').find({}).toArray(),
    db.collection('net_policy').findOne({ _id: 'global' }),
    db.collection('net_audit').find({}).sort({ at: -1 }).limit(200).toArray(),
  ]);
  const since = Date.now() - 24 * 3600 * 1000;
  const healthOf = (id: string) => healthOfRows(auditRows as Doc[], id, since);
  const regs: Doc[] = await db.collection('net_registry').find({}).sort({ createdAt: 1 }).limit(10).toArray();
  const regLocal = new Set(regs.filter((r) => r.local === true).map((r) => String(r._id)));
  const ladderDoc: Doc | null = await db.collection('net_policy').findOne({ _id: 'ladder' });
  const ladderIds = [...BRAIN_IDS, ...regs.map((r) => String(r._id))];
  const all = [...PROVIDERS.map((p) => ({ ...p, registry: false as boolean, baseUrl: '' as string, model: '' as string })), ...KEY_ROWS.map((p) => ({ ...p, registry: false as boolean, baseUrl: '' as string, model: '' as string })), ...regs.map((r) => ({ id: r._id as string, name: String(r.name), category: 'openai_compatible', docs: String(r.baseUrl), registry: true as boolean, baseUrl: String(r.baseUrl), model: String(r.model) }))];
  const day = new Date().toISOString().slice(0, 10);
  const budgetRows: Doc[] = await db.collection('net_budget').find({ ...countedFilter(), month: day.slice(0, 7) }).toArray();
  const mediaRows: Doc[] = await db.collection('media_jobs').find({ createdAt: { $gte: day + 'T00:00:00.000Z' } }).toArray();
  const dayUsd = new Map<string, number>();
  for (const r of budgetRows.filter((x) => x.day === day)) dayUsd.set(String(r.provider), +(((dayUsd.get(String(r.provider)) ?? 0) + (r.usd ?? 0)).toFixed(4)));
  for (const r of mediaRows) if (r.provider && Number(r.spentUsd) > 0) dayUsd.set(String(r.provider), +(((dayUsd.get(String(r.provider)) ?? 0) + Number(r.spentUsd)).toFixed(4)));
  const monthUsd = new Map<string, number>();
  for (const r of budgetRows) monthUsd.set(String(r.provider), +(((monthUsd.get(String(r.provider)) ?? 0) + (r.usd ?? 0)).toFixed(4)));
  const spend = { day: budgetRows.filter((r) => r.day === day).reduce((a, r) => a + (r.usd ?? 0), 0), month: budgetRows.reduce((a, r) => a + (r.usd ?? 0), 0) };
  const providers = all.map((p) => {
    const c = creds.find((x: Doc) => x._id === p.id);
    const storedPol = pols.find((x: Doc) => x._id === p.id);
    // pricingKnown: honest about what is stored - an existing record keeps its value (absent = false);
    //  only a provider with NO record yet gets the free-tier default.
    const pol = { ...PROVIDER_DEFAULT, ...(storedPol ?? {}), pricingKnown: storedPol ? storedPol.pricingKnown === true : FREE_PRICING_KNOWN.has(p.id) };
    delete (pol as Doc)._id;
    return {
      id: p.id, name: p.name, category: p.category, docs: p.docs, keyLink: (p as Doc).keyLink ?? '', keyHow: (p as Doc).keyHow ?? '', registry: p.registry, baseUrl: p.baseUrl, model: p.model, local: regLocal.has(p.id),
      canBrain: p.registry || BRAIN_IDS.includes(p.id),
      credential: c ? { last4: c.last4, status: c.status, updatedAt: c.updatedAt, verifiedAt: c.verifiedAt ?? null, verifyNote: c.verifyNote ?? '' } : null,
      policy: pol,
      health: healthOf(p.id),
      dayUsd: dayUsd.get(p.id) ?? 0,
      state: regLocal.has(p.id) ? (pol.enabled ? 'ready' : 'disabled') : !c ? 'no_credential' : !pol.enabled ? 'disabled' : c.status === 'failed' ? 'credential_failed' : 'ready',
      // One sentence saying why this provider cannot run right now ('' when it can). Shown on the network screen.
      blockedReason: providerBlockReason({ provider: p.id, credential: c ?? null, policy: pol, global: { ...GLOBAL_DEFAULT, ...(gl ?? {}) }, spentMonth: monthUsd.get(p.id) ?? 0, spentDay: dayUsd.get(p.id) ?? 0 }),
    };
  });
  const brainDoc: Doc | null = await db.collection('net_policy').findOne({ _id: 'brain' });
  const global = { ...GLOBAL_DEFAULT, ...(gl ?? {}) };
  delete (global as Doc)._id;
  const { rotationFlag, rotationLine } = await import('./_lib/rotate.js');
  return {
    masterKey: { configured: !!masterKey() },
    vault: rotationLine(await rotationFlag(db), knownKeys()[0]?.version ?? 1),
    active: await (async () => {
      // What is running right now. Expired entries are ignored, so a dead process cannot look active.
      const now = new Date().toISOString();
      const rows = (await db.collection('net_active').find({}).limit(50).toArray()) as Doc[];
      return rows.filter((x) => String(x.expiresAt ?? '') > now).map((x) => ({ provider: x.provider, at: x.at }));
    })(),
    brain: BRAIN_IDS.includes(brainDoc?.brain) || regs.some((r) => r._id === brainDoc?.brain) ? brainDoc!.brain : 'groq',
    ladder: (() => { const l = normalizeLadder(ladderDoc?.order, ladderIds); for (const r of regs) { const id = String(r._id); if (!l.includes(id) && l.length < 10) l.push(id); } return l; })(),
    gemini: { models: geminiModels(), search: geminiSearchModels() },
    searchLadder: await searchLadder(db),
    global,
    spend,
    providers,
    records: await providerRecords(db),
    usageAlerts: await (async () => { await usageAlertsScan(db); return usageAlertsOpen(db); })(),
    audit: auditRows.slice(0, 40).map((a: Doc) => ({ at: a.at, type: a.type, target: a.target, detail: a.detail })),
  };
}

/**
 * What the HUD bar needs on every page load: whether the link is cut and how the providers stand.
 * The full overview() also rotates the sealed vault, scans usage alerts and builds provider records,
 * which takes about ten seconds; the kill switch cannot wait that long to say what it is.
 */
export async function lightOverview(db: any): Promise<Doc> {
  const [creds, pols, gl, auditRows] = await Promise.all([
    db.collection('net_credentials').find({}).toArray(),
    db.collection('net_policy').find({}).toArray(),
    db.collection('net_policy').findOne({ _id: 'global' }),
    db.collection('net_audit').find({}).sort({ at: -1 }).limit(200).toArray(),
  ]);
  const since = Date.now() - 24 * 3600 * 1000;
  const global = { ...GLOBAL_DEFAULT, ...(gl ?? {}) };
  delete (global as Doc)._id;
  // Same rows the full overview counts, key rows included: a body that says "of 9" must not drop to 6
  // just because the bar asked a lighter question.
  const providers = [...PROVIDERS, ...KEY_ROWS].map((p) => {
    const c = creds.find((x: Doc) => x._id === p.id);
    const pol = { ...PROVIDER_DEFAULT, ...(pols.find((x: Doc) => x._id === p.id) ?? {}) };
    return {
      id: p.id,
      policy: { enabled: pol.enabled === true },
      state: !c ? 'no_credential' : !pol.enabled ? 'disabled' : c.status === 'failed' ? 'credential_failed' : 'ready',
      health: healthOfRows(auditRows as Doc[], p.id, since),
    };
  });
  return { light: true, global: { networkEnabled: global.networkEnabled, killSwitch: global.killSwitch }, providers };
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireSession(req, res))) return;
  try {
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'Store not configured' });
      return;
    }
    // The sealed vault moves to the next key version on the first request after a deploy that sets it.
    // Idempotent and flagged in the store; it verifies every record before it writes anything.
    try {
      const { rotateOnce } = await import('./_lib/rotate.js');
      await rotateOnce(db);
    } catch {
      /* never block the panel on the vault */
    }
    if (req.method === 'GET' && req.query?.audit) {
      const q = String(req.query.q ?? '').toLowerCase().slice(0, 80);
      const prefixes = String(req.query.types ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30);
      const from = String(req.query.from ?? '');
      const to = String(req.query.to ?? '');
      const lim = Math.min(5000, Math.max(1, Number(req.query.limit) || 300));
      const rows = await readRecentAudit(db, 5000);
      const hit = rows.filter((a) => (!from || a.at >= from) && (!to || a.at <= to + 'T23:59:59.999Z') && (!prefixes.length || prefixes.some((p) => String(a.type).startsWith(p))) && (!q || `${a.type} ${a.target} ${a.detail}`.toLowerCase().includes(q)));
      // Entries are written by the server and hold no secrets by design. DLP runs again on the way out as a second lock.
      const out = hit.slice(0, lim).map((a) => ({ at: a.at, type: a.type, target: a.target, detail: dlp(String(a.detail ?? '')).clean ? String(a.detail ?? '') : '[withheld by DLP]' }));
      res.status(200).json({ total: hit.length, kept: rows.length, entries: out });
      return;
    }
    if (req.method === 'GET' && req.query?.light) {
      res.status(200).json(await lightOverview(db));
      return;
    }
    if (req.method === 'GET') {
      res.status(200).json(await overview(db));
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const b = req.body ?? {};
    const action = String(b.action ?? '');
    const provider = String(b.provider ?? '');
    const policies = db.collection('net_policy') as any;
    const creds = db.collection('net_credentials') as any;

    if (action === 'rotate_keys') {
      // Re-seal every stored secret onto the newest master key, keeping the old seal beside it. Dry run by
      // default; the strict check is that the new seal opens with the new key alone.
      const { rotateSecrets, verifyRotation } = await import('./_lib/rotate.js');
      const apply = !!req.body?.apply;
      const report = apply ? await rotateSecrets(db, { apply: true }) : await verifyRotation(db);
      await db.collection('net_audit').insertOne({
        at: new Date().toISOString(),
        type: 'key_rotation',
        target: 'vault',
        detail: `${apply ? 'apply' : 'verify'}: ${report.records.filter((r) => r.strictNewest).length}/${report.records.length} on v${report.newestVersion}${report.error ? ` - ${report.error}` : ''}`.slice(0, 160),
      });
      res.status(200).json(report);
      return;
    }
    if (action === 'kill_switch') {
      const active = !!req.body?.active;
      const reason = String(req.body?.reason ?? '').slice(0, 120);
      await policies.updateOne({ _id: 'global' }, { $set: { killSwitch: { active, at: new Date().toISOString(), reason } } }, { upsert: true });
      await brainAudit(db, active ? 'kill_switch_activated' : 'kill_switch_deactivated', 'global', reason);
      // What is in flight right now, so the answer says what the switch is stopping rather than only that it is on.
      const running = active ? (await db.collection('net_active').find({}).limit(50).toArray() as Doc[]).filter((x) => String(x.expiresAt ?? '') > new Date().toISOString()) : [];
      res.status(200).json({ ok: true, killSwitch: { active, reason }, running: running.map((x) => x.provider) });
      return;
    } else if (action === 'log_settings_save') {
      await audit(db, 'settings_saved', String(b.scope ?? 'settings').slice(0, 20), String(b.detail ?? ''));
    } else if (action === 'set_brain') {
      const brain = String(b.brain ?? '');
      const regIds: string[] = (await db.collection('net_registry').find({}).toArray()).map((r: Doc) => r._id);
      if (![...BRAIN_IDS, ...regIds].includes(brain as any)) {
        const known = PROVIDERS_META.find((m) => m.id === brain);
        if (known) {
          res.status(400).json({ error: `${known.name} is not a chat brain. Its registered capabilities do not include answering chat, so it cannot be the default brain. Pick a provider with a brain capability.` });
        } else {
          res.status(400).json({ error: 'unknown brain' });
        }
        return;
      }
      await policies.updateOne({ _id: 'brain' }, { $set: { brain, at: new Date().toISOString() } }, { upsert: true });
      await audit(db, 'brain_changed', brain);
    } else if (action === 'set_global') {
      const patch: Doc = {
        networkEnabled: b.networkEnabled === true,
        globalDailyLimitUsd: num(b.globalDailyLimitUsd, 0, 1000, GLOBAL_DEFAULT.globalDailyLimitUsd),
        globalMonthlyLimitUsd: num(b.globalMonthlyLimitUsd, 0, 10000, GLOBAL_DEFAULT.globalMonthlyLimitUsd),
        maxProvidersPerRequest: num(b.maxProvidersPerRequest, 1, 3, 1),
        approvalThresholdUsd: num(b.approvalThresholdUsd, 0, 1000, GLOBAL_DEFAULT.approvalThresholdUsd),
        // The per-turn chat ceiling the gateway reads. Written here so the override the gateway honours can
        // actually be set: reading a setting nothing can save is the same as having no setting.
        chatTurnCapUsd: num(b.chatTurnCapUsd, 0, 1000, 0.1),
        paidExecutionRequiresApproval: b.paidExecutionRequiresApproval !== false,
      };
      await policies.updateOne({ _id: 'global' }, { $set: patch }, { upsert: true });
      await audit(db, 'network_policy_updated', 'global', JSON.stringify(patch).slice(0, 140));
    } else if (action === 'registry_add') {
      const name = String(b.name ?? '').trim().slice(0, 30);
      const baseUrl = String(b.baseUrl ?? '').trim().replace(/\/+$/, '');
      const model = String(b.model ?? '').trim().slice(0, 80);
      const id = 'x-' + slug(name);
      const count = await db.collection('net_registry').countDocuments({});
      const local = await detectLocal(baseUrl);
      const bad = name.length < 2 || !slug(name) ? 'name too short' : !model ? 'model required' : local ? localUrlError(baseUrl) : badRegistryUrl(baseUrl) ?? (await checkUrl(baseUrl)) ?? (count >= 5 ? 'registry full (5)' : IDS.includes(id) || (await db.collection('net_registry').findOne({ _id: id })) ? 'name already used' : null);
      if (bad) {
        res.status(400).json({ error: `Cannot add provider: ${bad}` });
        return;
      }
      await db.collection('net_registry').insertOne({ _id: id, name, baseUrl, model, local, createdAt: new Date().toISOString() });
      await policies.updateOne({ _id: id }, { $set: { ...PROVIDER_DEFAULT, allowedModels: [model] } }, { upsert: true });
      await audit(db, 'registry_added', id, `${name} ${new URL(baseUrl).host}${local ? ' LOCAL' : ''}`);
    } else if (action === 'registry_remove') {
      const id = String(b.provider ?? '');
      if (!(await db.collection('net_registry').findOne({ _id: id }))) {
        res.status(400).json({ error: 'not a registry provider' });
        return;
      }
      await db.collection('net_registry').deleteOne({ _id: id });
      await creds.deleteOne({ _id: id });
      await policies.deleteOne({ _id: id });
      const ld: Doc | null = await policies.findOne({ _id: 'ladder' });
      if (ld) await policies.updateOne({ _id: 'ladder' }, { $set: { order: (ld.order ?? []).filter((x: string) => x !== id) } });
      await audit(db, 'registry_removed', id);
    } else if (action === 'ladder_save') {
      const regIds: string[] = (await db.collection('net_registry').find({}).toArray()).map((r: Doc) => r._id);
      const order = normalizeLadder(b.order, [...IDS, ...regIds]);
      await policies.updateOne({ _id: 'ladder' }, { $set: { order, at: new Date().toISOString() } }, { upsert: true });
      await audit(db, 'ladder_saved', 'ladder', order.join(' > ') || 'empty');
    } else if (action === 'search_ladder_save') {
      const known = ['gemini', 'tavily'];
      const raw = (Array.isArray(b.order) ? b.order : []).map((x: unknown) => String(x)).filter((x: string) => known.includes(x));
      const order = raw.filter((x: string, i: number) => raw.indexOf(x) === i);
      await policies.updateOne({ _id: 'search_ladder' }, { $set: { order, at: new Date().toISOString() } }, { upsert: true });
      await audit(db, 'search_ladder_saved', 'search', order.join(' > ') || 'empty');
    } else if (IDS.includes(provider) || KEY_ROW_IDS.includes(provider) || !!(await db.collection('net_registry').findOne({ _id: provider }))) {
      if (action === 'set_provider') {
        const patch: Doc = {
          enabled: b.enabled === true,
          allowAutomaticRouting: b.allowAutomaticRouting === true,
          allowedModels: (Array.isArray(b.allowedModels) ? b.allowedModels : []).map((m: unknown) => String(m).trim().slice(0, 80)).filter(Boolean).slice(0, 20),
          dailySpendLimitUsd: b.dailySpendLimitUsd === null || b.dailySpendLimitUsd === '' ? null : num(b.dailySpendLimitUsd, 0, 1000, 0),
          monthlySpendLimitUsd: num(b.monthlySpendLimitUsd, 0, 10000, 0),
          maxSensitivityAllowed: SENS.includes(String(b.maxSensitivityAllowed)) ? String(b.maxSensitivityAllowed) : 'internal',
          privacyPolicyAccepted: b.privacyPolicyAccepted === true,
          pricingKnown: b.pricingKnown === true,
        };
        const localReg = await db.collection('net_registry').findOne({ _id: provider, local: true });
        if (patch.enabled && !localReg && !(await creds.findOne({ _id: provider }))) {
          res.status(400).json({ error: 'Add a credential before enabling this provider' });
          return;
        }
        await policies.updateOne({ _id: provider }, { $set: patch }, { upsert: true });
        await audit(db, patch.enabled ? 'provider_enabled' : 'provider_disabled', provider, `limits d${patch.dailySpendLimitUsd}/m${patch.monthlySpendLimitUsd}`);
      } else if (action === 'set_credential') {
        const key = masterKey();
        if (!key) {
          res.status(409).json({ error: 'Master key is not configured on the server' });
          return;
        }
        const secret = String(b.secret ?? '').trim();
        if (provider === 'cloudflare' && !/^[a-f0-9]{32}:[A-Za-z0-9_-]{20,200}$/.test(secret)) {
          res.status(400).json({ error: 'Cloudflare needs ACCOUNT_ID:API_TOKEN (the 32 character account id, a colon, then the token)' });
          return;
        }
        if (secret.length < 8 || secret.length > 300 || /\s/.test(secret)) {
          res.status(400).json({ error: 'That does not look like an API key' });
          return;
        }
        const existed = !!(await creds.findOne({ _id: provider }));
        const now = new Date().toISOString();
        await creds.replaceOne({ _id: provider }, { _id: provider, ...seal(provider, secret, key), last4: secret.slice(-4), keyVersion: 'v' + newestKey(key).version, status: 'unverified', createdAt: now, updatedAt: now }, { upsert: true });
        await audit(db, existed ? 'credential_replaced' : 'credential_added', provider, `ending ${secret.slice(-4)}`);
      } else if (action === 'remove_credential') {
        await creds.deleteOne({ _id: provider });
        await policies.updateOne({ _id: provider }, { $set: { enabled: false } }, { upsert: true });
        await audit(db, 'credential_removed', provider);
      } else if (action === 'local_check') {
        const reg = await db.collection('net_registry').findOne({ _id: provider, local: true });
        if (!reg) {
          res.status(400).json({ error: 'not a local provider' });
          return;
        }
        const ok = b.ok === true;
        const detail = String(b.detail ?? '').slice(0, 120);
        await policies.updateOne({ _id: provider }, { $set: { localCheck: { ok, at: new Date().toISOString(), detail } } }, { upsert: true });
        await audit(db, 'local_check', provider, `${ok ? 'reachable' : 'UNREACHABLE'}${detail ? ` ${detail}` : ''}`);
      } else if (action === 'list_models') {
        // Read-only: asks the provider which models this key can use (a free listing call, no tokens). Falls back to the built-in defaults, labelled.
        const reg: Doc | null = await db.collection('net_registry').findOne({ _id: provider });
        const key = masterKey();
        const rec = await creds.findOne({ _id: provider });
        let secret = '';
        try { if (key && rec) secret = open(provider, rec, key); } catch { secret = ''; }
        if (!secret && provider === 'gemini') secret = await geminiServerKey();
        const urls: Record<string, [string, Record<string, string>]> = {
          openai: ['https://api.openai.com/v1/models', { Authorization: `Bearer ${secret}` }],
          groq: ['https://api.groq.com/openai/v1/models', { Authorization: `Bearer ${secret}` }],
          openrouter: ['https://openrouter.ai/api/v1/models', {}],
          anthropic: ['https://api.anthropic.com/v1/models?limit=100', { 'x-api-key': secret, 'anthropic-version': '2023-06-01' }],
          gemini: ['https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': secret }],
        };
        const target = reg ? ([String(reg.baseUrl).replace(/\/+$/, '') + '/models', { Authorization: `Bearer ${secret}` }] as [string, Record<string, string>]) : urls[provider];
        const defaults = reg ? [String(reg.model)] : providerModels(provider);
        let live: string[] = [];
        let why = '';
        if (reg?.local) why = 'local provider: type or test it from the browser';
        else if (!secret && provider !== 'openrouter') why = 'no key saved yet';
        else if (target) {
          try {
            const r = await fetch(target[0], { headers: target[1], signal: AbortSignal.timeout(8000) });
            if (r.ok) live = parseModelList(provider, await r.json().catch(() => ({})));
            else why = `provider answered ${r.status}`;
          } catch { why = 'provider unreachable'; }
        }
        res.status(200).json({ models: live.length ? live : defaults, source: live.length ? 'live' : 'defaults', why: live.length ? '' : why || 'provider returned no models' });
        return;
      } else if (action === 'verify_credential') {
        const gl: any = await policies.findOne({ _id: 'global' });
        if (gl?.killSwitch?.active) {
          res.status(423).json({ error: 'Kill switch is active' });
          return;
        }
        if (await db.collection('net_registry').findOne({ _id: provider, local: true })) {
          res.status(400).json({ error: 'Local providers are tested from your browser (TEST in PROVIDERS), the cloud cannot reach them' });
          return;
        }
        const key = masterKey();
        const rec = await creds.findOne({ _id: provider });
        if (!key || !rec) {
          res.status(400).json({ error: 'No credential to verify' });
          return;
        }
        let status: 'verified' | 'failed' | 'unverified' = 'failed';
        let note = '';
        try {
          const v = await verifyKey(provider, open(provider, rec, key), await db.collection('net_registry').findOne({ _id: provider }));
          status = v.status;
          note = v.note ?? '';
        } catch {
          status = 'failed';
        }
        await creds.updateOne({ _id: provider }, { $set: { status, verifiedAt: new Date().toISOString(), verifyNote: note } });
        await audit(db, status === 'verified' ? 'credential_verified' : 'credential_verification_failed', provider, note || status);
      } else {
        res.status(400).json({ error: 'unknown action' });
        return;
      }
    } else {
      res.status(400).json({ error: 'unknown provider or action' });
      return;
    }
    res.status(200).json(await overview(db));
  } catch (e: any) {
    await resetDb();
    res.status(502).json({ error: 'Network store unreachable', detail: String(e?.message ?? e).slice(0, 100) });
  }
}
