import crypto from 'node:crypto';
import { open as openSealed, knownKeys } from './seal.js';
import { writeAudit } from './data/audit.js';
import { providersWith, TASK_STRENGTHS, PROVIDER_QUALITY, QUALITY_ROUTED, type TaskType } from './provider-records.js';

type Doc = Record<string, any>;

export const BRAINS = ['groq', 'openai', 'gemini', 'openrouter', 'anthropic', 'manus'] as const;
/** Selectable brain ids, derived from the capability matrix (stage 3): every company whose brain cell is live,
 *  plus Manus, selectable but always falling back (agent service, no chat dispatch wired). Same set as BRAINS today; a test pins that. */
export const BRAIN_IDS: string[] = [...new Set([...providersWith('brain'), 'manus'])];
export type BrainId = string;

const EXTERNAL: Record<string, { url: string; model: string; label: string }> = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', label: 'OpenAI' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-flash-lite-latest', label: 'Gemini' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini', label: 'OpenRouter' },
  // Anthropic's OpenAI-compatible endpoint (their compatibility layer, beta). Not tested with a real key yet.
  anthropic: { url: 'https://api.anthropic.com/v1/chat/completions', model: 'claude-3-5-haiku-latest', label: 'Anthropic Claude' },
  // Manus is an agent service: its brain candidate runs as a task (api/_lib/manus.ts), never as a chat completion.
  manus: { url: '', model: 'manus', label: 'Manus' },
};

export type BrainPlan =
  | { kind: 'groq'; brain: BrainId; fallback?: string }
  | { kind: 'real'; brain: BrainId; label: string; url: string; model: string; models: string[]; secret: string };

export function masterKey(): Buffer | null {
  const raw = process.env.JARVIS_MASTER_KEY;
  if (!raw || raw.length < 32) return null;
  return crypto.scryptSync(raw, 'jarvis-net-v1', 32);
}

/** Open a sealed credential. Versioned: the record's own key version is tried first, then every other key the
 *  deployment knows (current, previous, and a rotation's next key), then the previous seal left by a rotation. */
export function openSecret(provider: string, rec: Doc, key: Buffer): string {
  const keys = knownKeys();
  return openSealed(rec, provider, keys.length ? keys : [{ version: 1, key }]);
}

/** Gemini key for server-side voice endpoints (TTS/STT), resolved exactly like the chat brain resolves it:
 *  env first, then the credential the owner saved in the app (encrypted store). Without this, a saved-in-app
 *  key ran chat on Gemini while the voice endpoints silently fell back to English-only Groq voices. */
export async function geminiServerKey(): Promise<string> {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try {
    const { getDb } = await import('./db.js');
    const db = await getDb();
    if (!db) return '';
    const [gl, pol, cred] = await Promise.all([
      db.collection('net_policy').findOne({ _id: 'global' }),
      db.collection('net_policy').findOne({ _id: 'gemini' }),
      db.collection('net_credentials').findOne({ _id: 'gemini' }),
    ]);
    if (gl?.killSwitch?.active || !pol?.enabled || !cred || cred.status === 'failed') return '';
    const mk = masterKey();
    if (!mk) return '';
    return openSecret('gemini', cred, mk) || '';
  } catch {
    return '';
  }
}

/** One audit line, written through the data layer so every trail row has the same shape. */
export async function brainAudit(db: any, type: string, target: string, detail = '', extra: Doc = {}): Promise<void> {
  await writeAudit(db, { type, target, detail, ...(extra.code ? { code: String(extra.code) } : {}) });
}

/** Ordered Gemini models: the base of the brain chain. GEMINI_MODELS wins, else GEMINI_MODEL first, then the rest. */
export function geminiModels(): string[] {
  const env = (process.env.GEMINI_MODELS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const first = (process.env.GEMINI_MODEL ?? '').trim();
  const def = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash'];
  const list = env.length ? env : [...(first ? [first] : []), ...def];
  return list.filter((m, i) => list.indexOf(m) === i);
}

/** Ordered Gemini models for Google Search grounding. flash-lite has no free grounding quota, so the 2.x flash models lead. */
export function geminiSearchModels(): string[] {
  const env = (process.env.GEMINI_SEARCH_MODELS ?? process.env.GEMINI_SEARCH_MODEL ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const def = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const list = env.length ? env : def;
  return list.filter((m, i) => list.indexOf(m) === i);
}

/** Models for Google MAPS grounding, tried in order. Per the official "Grounding with Google Maps" docs (developers.googleblog / ai.google.dev/grounding-with-google-maps):
 *  only specific models support the google_maps tool, and only Gemini 3+ models carry the 5,000 free requests/month;
 *  Gemini 2.5 and older bill $25 per 1,000 grounded prompts with NO free tier. So the default list is Gemini 3+ models
 *  from the official supported list ONLY - an older model here would bill silently, and MAPS_MONTHLY_CAP assumes free.
 *  Live regression 2026-12-03: gemini-2.5-flash and gemini-2.0-flash 404 on the google_maps tool (not in the supported list). */
export function geminiMapsModels(): string[] {
  const env = (process.env.GEMINI_MAPS_MODELS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const def = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview'];
  const list = env.length ? env : def;
  return list.filter((m, i) => list.indexOf(m) === i);
}

/** Default models per provider, tried in order inside that provider's slot. */
export function providerModels(brain: string): string[] {
  switch (brain) {
    case 'gemini': return geminiModels();
    case 'groq': return [process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b', process.env.GROQ_STANDARD_MODEL ?? 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].filter((m, i, a) => a.indexOf(m) === i);
    case 'openai': return ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'];
    case 'anthropic': return ['claude-3-5-haiku-latest', 'claude-3-5-sonnet-latest'];
    case 'openrouter': return ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet'];
    default: return [];
  }
}

/** The models to try for one provider: the models the user allowed if he set any, else the defaults. */
export function modelsFor(brain: string, allowed?: unknown): string[] {
  const list = Array.isArray(allowed) ? allowed.map((m) => String(m).trim()).filter(Boolean) : [];
  const out = list.length ? list : providerModels(brain);
  return out.filter((m, i) => out.indexOf(m) === i);
}

export const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

/** Pure: keep only known, unique ids in order, at most 10. Groq is an ordinary slot the user can place. */
export function normalizeLadder(order: unknown, known: string[]): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(order) ? order : []) {
    const id = String(x);
    if (known.includes(id) && !out.includes(id)) out.push(id);
    if (out.length >= 10) break;
  }
  return out;
}

/** Pure: the base URL of an OpenAI-compatible provider must be plain https without credentials or odd ports. */
export function badRegistryUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'not a valid URL';
  }
  if (u.protocol !== 'https:') return 'https only';
  if (u.username || u.password) return 'URL carries credentials';
  if (u.port && u.port !== '443') return 'unusual port';
  if (u.search || u.hash) return 'no query or fragment';
  return null;
}

type Def = { url: string; model: string; label: string; local?: boolean };
async function defOf(db: any, id: string): Promise<Def | null> {
  if (EXTERNAL[id]) return EXTERNAL[id];
  const r: Doc | null = await db.collection('net_registry').findOne({ _id: id });
  return r ? { url: String(r.baseUrl).replace(/\/+$/, '') + '/chat/completions', model: String(r.model), label: String(r.name), local: r.local === true } : null;
}

/** Hostnames that mean "on the user's own machine or LAN" (Ollama, LM Studio, ...). */
export function isLocalHostName(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^10\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)) return true;
  return false;
}

/** Validation for a LOCAL provider URL: http or https, any port, no credentials, no query. */
export function localUrlError(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'not a valid URL';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'http or https only';
  if (u.username || u.password) return 'URL carries credentials';
  if (u.search || u.hash) return 'no query or fragment';
  return null;
}

export async function ladderFor(db: any, primary: string): Promise<string[]> {
  const doc: Doc | null = await db.collection('net_policy').findOne({ _id: 'ladder' });
  const order = (Array.isArray(doc?.order) ? doc!.order : []).map(String).filter((x: string) => x !== primary);
  // Stage 3: a custom provider joins ORDER on its own, at the end, until the user moves and saves it.
  const regs: Doc[] = await db.collection('net_registry').find({}).sort({ createdAt: 1 }).limit(10).toArray();
  for (const r of regs) {
    const id = String(r._id);
    if (id !== primary && !order.includes(id) && order.length < 10) order.push(id);
  }
  return order;
}

/**
 * The full chain: the selected brain, then the ladder in the order the user saved, and Groq wherever
 * he placed it (last, if he never placed it). Nothing jumps to Groq by default any more.
 */
export async function brainChain(db: any, primary: string): Promise<string[]> {
  const chain = [primary, ...(await ladderFor(db, primary))];
  if (primary !== 'groq' && !chain.includes('groq')) chain.push('groq');
  return chain;
}

/**
 * Build a plan for one provider. Anything that stops it from running (kill switch, network off,
 * missing or failed key, disabled) is an explicit, logged fallback.
 */
export async function planFor(db: any, brain: string, asLadder = false): Promise<BrainPlan> {
  if (brain === 'groq') return { kind: 'groq', brain };
  const ext = await defOf(db, brain);
  if (!ext) return { kind: 'groq', brain, fallback: 'provider not found; used Groq' };
  if (ext.local) {
    await brainAudit(db, asLadder ? 'ladder_skip' : 'brain_fallback', brain, 'local provider: reachable from the user browser only, not from the cloud');
    return { kind: 'groq', brain, fallback: `${ext.label} is a local provider (reachable from your browser only); used Groq` };
  }
  const [gl, pol, cred] = await Promise.all([
    db.collection('net_policy').findOne({ _id: 'global' }),
    db.collection('net_policy').findOne({ _id: brain }),
    db.collection('net_credentials').findOne({ _id: brain }),
  ]);
  const fb = async (why: string): Promise<BrainPlan> => {
    await brainAudit(db, asLadder ? 'ladder_skip' : 'brain_fallback', brain, why);
    return { kind: 'groq', brain, fallback: `${ext.label} unavailable (${why}); used Groq` };
  };
  if (gl?.killSwitch?.active) return fb('kill switch active');
  if (gl?.networkEnabled !== true) return fb('network disabled');
  if (!pol?.enabled) return fb('provider disabled');
  if (!cred) return fb('no key');
  if (cred.status === 'failed') return fb('key failed verification');
  const key = masterKey();
  if (!key) return fb('master key missing');
  let secret = '';
  try {
    secret = openSecret(brain, cred, key);
  } catch {
    return fb('key unreadable');
  }
  const models = modelsFor(brain, pol.allowedModels);
  const model = models[0] ?? ext.model;
  return { kind: 'real', brain, label: ext.label, url: ext.url, model, models: models.length ? models : [model], secret };
}

/** Stage 3.5: in automatic mode a classified task type prefers the first provider in the user's ORDER that is
 *  enabled (real mode) and declared strong at that type. Returns null when nothing strong is enabled - the
 *  caller keeps the ordinary selection, and the ladder fallback still applies. */
export async function taskRoutedPlan(db: any, taskType: TaskType): Promise<{ plan: BrainPlan; note: string } | null> {
  const sel: Doc | null = await db.collection('net_policy').findOne({ _id: 'brain' });
  const stored = String(sel?.brain ?? 'groq');
  const seen = new Set<string>();
  // Quality-routed task types (analysis/code) collect every runnable strength match, then pick the
  //  highest declared quality - ties and every other type keep the user's ORDER (first runnable wins).
  const qualityRouted = QUALITY_ROUTED.has(taskType);
  const picks: Array<{ cand: string; plan: BrainPlan }> = [];
  for (const cand of await brainChain(db, stored)) {
    if (seen.has(cand)) continue;
    seen.add(cand);
    if (!(TASK_STRENGTHS[cand] ?? []).includes(taskType)) continue;
    const pol: Doc | null = cand === 'groq' ? { enabled: true } : await db.collection('net_policy').findOne({ _id: cand });
    if (!pol?.enabled) continue;
    const plan = await planFor(db, cand);
    if (plan.kind === 'real' || plan.kind === 'groq') {
      picks.push({ cand, plan });
      if (!qualityRouted) break;
    }
  }
  if (!picks.length) return null;
  let pick = picks[0]!;
  if (qualityRouted && picks.length > 1) {
    for (const p of picks.slice(1)) if ((PROVIDER_QUALITY[p.cand]?.quality ?? 0) > (PROVIDER_QUALITY[pick.cand]?.quality ?? 0)) pick = p;
  }
  const q = PROVIDER_QUALITY[pick.cand];
  const detail = q ? ` (quality ${q.quality}/5, ${q.privacy})` : '';
  return { plan: pick.plan, note: `task routing: ${taskType} -> ${pick.plan.kind === 'real' ? pick.plan.label : 'Groq'}${detail}` };
}

/** The server decides the brain for every chat from the stored selection.
 *  Stage 3: the main brain must be an enabled provider. A disabled selection falls to the first enabled
 *  member of the user's ladder; if none is enabled, planFor records the
 *  honest fallback to Groq exactly as before. */
export async function planBrain(db: any): Promise<BrainPlan> {
  if (!db) return { kind: 'groq', brain: 'groq' };
  const sel: Doc | null = await db.collection('net_policy').findOne({ _id: 'brain' });
  // Factory default: a fresh install answers on Gemini, the documented default. A stored selection always wins.
  const id = String(sel?.brain ?? 'gemini');
  const ok = BRAIN_IDS.includes(id) || !!(await db.collection('net_registry').findOne({ _id: id }));
  if (!ok) {
    await brainAudit(db, 'brain_fallback', id, 'selected brain is not a chat-capable provider; falling back to Groq');
    return planFor(db, 'groq');
  }
  if (id === 'groq') return planFor(db, id);
  const pol: Doc | null = await db.collection('net_policy').findOne({ _id: id });
  if (pol?.enabled) return planFor(db, id);
  for (const cand of await ladderFor(db, id)) {
    if (cand === 'groq' || cand === id) continue;
    const cp: Doc | null = await db.collection('net_policy').findOne({ _id: cand });
    if (cp?.enabled) {
      await brainAudit(db, 'brain_fallback', id, `selected brain is disabled; main brain is now ${cand} (first enabled in ORDER)`);
      return planFor(db, cand);
    }
  }
  return planFor(db, id);
}


/** Pull model ids out of a provider's /models answer. Gemini keeps only models that can generate text; everything is deduped, sorted, capped. */
export function parseModelList(provider: string, j: any): string[] {
  let ids: string[] = [];
  if (provider === 'gemini') ids = (j?.models ?? []).filter((m: any) => (m?.supportedGenerationMethods ?? []).includes('generateContent')).map((m: any) => String(m?.name ?? '').replace(/^models\//, ''));
  else ids = (j?.data ?? j?.models ?? []).map((m: any) => String(m?.id ?? m?.name ?? ''));
  return ids.map((x) => x.trim().slice(0, 80)).filter((x, i, a) => x && a.indexOf(x) === i).sort().slice(0, 200);
}
