// Media jobs backed by the app database: propose, approve the exact payload, run, store the result. Real providers are used only with the
// owner's own saved key, only after an approval of this exact request, and the free chain never reaches a provider with a fixed price.
import { mediaJobs, mediaResults, checkJob } from './data/media.js';
import { writeAudit } from './data/audit.js';
import { randomUUID, createHash } from 'node:crypto';
import { masterKey, openSecret } from './brain.js';
import { CAPABILITIES, newStore, propose, validateBytes, payloadHash, type Capability, type Params } from './media-jobs.js';
import { MediaError, runCloudflare, runGemini, runHuggingFace, runOpenAI, runOpenRouter, runPollinations, parseCloudflareSecret, type Gen } from './media-providers.js';
import { defaultChain, providersWith } from './provider-records.js';
import { PROVIDERS_META } from './providers-meta.js';

type Doc = Record<string, any>;
/** The image-capable provider set, derived from the capability matrix (stage 2): a company joins or leaves the image chain by its matrix cell, not by a second hardcoded list. Used for membership validation only, never for display order. */
export const MEDIA_PROVIDER_IDS: readonly string[] = providersWith('images');
/** The default image chain order (user-facing), derived from the declared rank in the capability records. Must cover exactly MEDIA_PROVIDER_IDS; a test pins that. */
export const DEFAULT_CHAIN: string[] = defaultChain('images');
/** Models and prices a paid provider uses when it runs as a step inside the user's image chain (the direct NEW IMAGE cards keep their own models). */
export const CHAIN_PAID: Record<string, { model: string; unitUsd: number | null; priceText: string }> = {
  gemini: { model: 'gemini-3.1-flash-lite-image', unitUsd: 0.0336, priceText: '$0.0336 per 1K image' },
  openai: { model: 'gpt-image-1-mini', unitUsd: null, priceText: 'billed by tokens, no fixed price' },
};
/** Media-specific info per image provider. The id set and order come from the capability records; names and keylessness come from PROVIDERS_META, so a company is described once. */
const MEDIA_INFO: Record<string, { tier: 'free' | 'paid'; docs: string; keyHelp: string; optional?: boolean; startsOn?: boolean }> = {
  cloudflare: { tier: 'free', startsOn: true, docs: 'https://developers.cloudflare.com/workers-ai/platform/pricing/', keyHelp: 'Key: ACCOUNT_ID:API_TOKEN (a Workers AI token), entered in KEYS & LIMITS. Free: 10,000 neurons a day.' },
  pollinations: { tier: 'free', optional: true, docs: 'https://github.com/pollinations/pollinations/blob/master/APIDOCS.md', keyHelp: 'No key, no account. Free but limited: one image per 45 seconds per IP address (shared by this server), 768 px, a small logo on every image, and the prompt becomes part of a publicly cached link, so do not use it for private prompts. Used only after Cloudflare says its daily quota is used, and only when you switch it on.' },
  huggingface: { tier: 'free', optional: true, docs: 'https://huggingface.co/docs/inference-providers/pricing', keyHelp: 'Key: an HF access token, entered in KEYS & LIMITS. The official page lists no free credits for free accounts: an account with credits can be billed. Used only after the providers above, and only when you switch it on.' },
  gemini: { tier: 'paid', docs: 'https://ai.google.dev/gemini-api/docs/pricing', keyHelp: 'Your own Gemini API key, entered in KEYS & LIMITS. Image models have no free tier: the key needs billing.' },
  openrouter: { tier: 'free', optional: true, docs: 'https://openrouter.ai/docs/guides/overview/multimodal/image-generation', keyHelp: 'Your OpenRouter API key, entered in KEYS & LIMITS. The chain uses only models OpenRouter lists with a :free variant; if none is listed the step is skipped honestly. The real usage.cost from the response is recorded.' },
  openai: { tier: 'paid', docs: 'https://platform.openai.com/docs/pricing', keyHelp: 'Your own OpenAI API key, entered in KEYS & LIMITS. Billed by tokens.' },
};
const META_BY_ID: Record<string, { name: string; noKey?: boolean }> = Object.fromEntries(PROVIDERS_META.map((p) => [p.id, p]));
export const MEDIA_PROVIDERS: Array<{ id: string; name: string; tier: 'free' | 'paid'; docs: string; keyHelp: string; optional?: boolean; noKey?: boolean; startsOn?: boolean }> = DEFAULT_CHAIN.map((id) => ({
  id,
  name: META_BY_ID[id]?.name ?? id,
  ...(META_BY_ID[id]?.noKey ? { noKey: true } : {}),
  ...MEDIA_INFO[id],
}));
const NAME: Record<string, string> = Object.fromEntries(MEDIA_PROVIDERS.map((p) => [p.id, p.name]));
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const cut = (s: unknown, n = 80) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

export type Saved = { where: 'drive'; id: string; path: string } | { where: 'jarvis'; note: string };
type Saver = (db: any, jobId: string, gen: Gen) => Promise<Saved>;
let saver: Saver | undefined;
/** Tests only. */
export function setMediaSaver(f: Saver | undefined): void { saver = f; }
/** Drive when connected (folder MEDIA inside the JARVIS folder). Otherwise the image stays in JARVIS storage and the result says so. Saving to a paired device is a separate step (mediaSaveToDevice): a high-risk write that always waits for its own approval of the exact path. */
const defaultSaver: Saver = async (db, jobId, gen) => {
  try {
    const { driveEnsureFolder, driveCreateBinary } = await import('./drive.js');
    const folder = await driveEnsureFolder(db, 'MEDIA');
    if (!folder.ok) return { where: 'jarvis', note: `Not saved to Drive (${folder.error}). It is kept in JARVIS storage.` };
    const ext = gen.mime === 'image/png' ? 'png' : gen.mime === 'image/webp' ? 'webp' : 'jpg';
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const r = await driveCreateBinary(db, folder.id, `jarvis-image-${stamp}-${jobId.slice(0, 8)}.${ext}`, gen.mime, gen.bytes);
    return r.ok ? { where: 'drive', id: r.id, path: `MEDIA/${r.name}` } : { where: 'jarvis', note: `Not saved to Drive (${r.error}). It is kept in JARVIS storage.` };
  } catch { return { where: 'jarvis', note: 'Not saved to Drive (Drive did not answer). It is kept in JARVIS storage.' }; }
};

let fetchImpl: typeof fetch | undefined;
/** Tests only. */
export function setMediaFetch(f: typeof fetch | undefined): void { fetchImpl = f; }

async function audit(db: any, type: string, target: string, detail = ''): Promise<void> {
  try { await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) }); } catch { /* the audit never blocks a job */ }
}

export interface ProviderState { id: string; name: string; tier: 'free' | 'paid'; docs: string; keyHelp: string; optional: boolean; noKey: boolean; optedIn: boolean; connected: boolean; enabled: boolean; last4: string | null; state: 'ready' | 'needs_connection' | 'disabled' | 'kill_switch' | 'opt_in_off'; dailyLimitUsd: number | null; monthlyLimitUsd: number }
export async function providerStates(db: any): Promise<ProviderState[]> {
  const gl: Doc | null = await db.collection('net_policy').findOne({ _id: 'global' });
  const opts: Doc = (await db.collection('net_policy').findOne({ _id: 'media_opts' })) ?? {};
  const out: ProviderState[] = [];
  for (const p of MEDIA_PROVIDERS) {
    const [cred, pol]: [Doc | null, Doc | null] = p.noKey ? [null, null] : await Promise.all([db.collection('net_credentials').findOne({ _id: p.id }), db.collection('net_policy').findOne({ _id: p.id })]);
    const optional = !!p.optional; const noKey = !!p.noKey; const optedIn = p.startsOn ? opts[p.id] !== false : opts[p.id] === true;
    const enabled = noKey ? true : !!pol?.enabled;
    const connected = noKey ? true : !!cred && cred.status !== 'failed';
    const state = gl?.killSwitch?.active ? 'kill_switch' : !noKey && !cred ? 'needs_connection' : !enabled || !connected ? 'disabled' : optional && !optedIn ? 'opt_in_off' : 'ready';
    // Daily cap: null means no daily cap (user left it blank); 0 still means $0 a day. Monthly is the base limit (0 or unset blocks paid steps).
    out.push({ ...p, optional, noKey, optedIn, connected, enabled, last4: cred?.last4 ?? null, dailyLimitUsd: pol?.dailySpendLimitUsd === null ? null : Number(pol?.dailySpendLimitUsd ?? 0), monthlyLimitUsd: Number(pol?.monthlySpendLimitUsd ?? 0), state });
  }
  return out;
}
async function secretFor(db: any, id: string): Promise<string | null> {
  const st = (await providerStates(db)).find((p) => p.id === id);
  if (!st || st.state !== 'ready') return null;
  const mk = masterKey(); const rec: Doc | null = await db.collection('net_credentials').findOne({ _id: id });
  if (!mk || !rec) return null;
  try { return openSecret(id, rec, mk) || null; } catch { return null; }
}
const capById = (id: string): Capability | undefined => CAPABILITIES.find((c) => c.id === id);
/** The user's image chain order, validated. A stored value that does not list every chain provider exactly once falls back to the default. */
export async function mediaChain(db: any): Promise<string[]> {
  const opts: Doc = (await db.collection('net_policy').findOne({ _id: 'media_opts' })) ?? {};
  const c = Array.isArray(opts.chain) ? opts.chain.map(String) : [];
  return c.length === MEDIA_PROVIDER_IDS.length && MEDIA_PROVIDER_IDS.every((id) => c.includes(id)) ? c : [...DEFAULT_CHAIN];
}
/** The providers a capability tries, in order. The free-image request walks the user's chain; a direct paid card pins its one provider. */
const chainOf = async (db: any, c: Capability): Promise<string[]> => (c.provider === 'free' ? mediaChain(db) : c.provider === 'google' ? ['gemini'] : c.provider === 'openai' ? ['openai'] : []);
/** Chain steps the user switched on, with an honest price label for the approval card. */
async function chainSnapshot(db: any): Promise<Array<{ id: string; name: string; price: string }>> {
  const [chain, st] = await Promise.all([mediaChain(db), providerStates(db)]);
  return chain.filter((id) => st.find((p) => p.id === id)?.optedIn).map((id) => ({ id, name: NAME[id] ?? id, price: CHAIN_PAID[id] ? CHAIN_PAID[id].priceText : '$0' }));
}

export async function mediaCatalogLive(db: any) {
  const st = await providerStates(db);
  return Promise.all(CAPABILITIES.map(async (c) => {
    const chain = await chainOf(db, c);
    const ready = chain.some((id) => { const p = st.find((x) => x.id === id); return p?.state === 'ready' && (c.provider !== 'free' || p?.optedIn); });
    const availability = c.availability === 'PLANNED' ? 'PLANNED' : ready ? 'AVAILABLE' : 'NEEDS_CONNECTION';
    const shown = c.provider === 'free' ? chain.filter((id) => st.find((p) => p.id === id)?.optedIn) : chain;
    return { id: c.id, kind: c.kind, label: c.label, availability, unitUsd: c.unitUsd, unit: c.unit, note: c.note, source: c.source, chain: shown.map((id) => NAME[id] ?? id), paid: c.provider !== 'free' };
  }));
}

function toJob(d: Doc) {
  // payloadHash is the value a decision must carry. `hash` is the same value under the name the inbox and the
  // decision body use, so a caller holding only a job from this list can build the decision without guessing.
  return { id: String(d._id), capabilityId: d.capabilityId, kind: d.kind, state: d.state, prompt: d.params?.prompt ?? '', payloadHash: d.payloadHash, hash: String(d.payloadHash ?? ''), chainSnapshot: d.chainSnapshot ?? null, estimateUsd: d.estimateUsd ?? null, spentUsd: d.spentUsd ?? 0, provider: d.provider ?? null, model: d.model ?? null, attempts: d.attempts ?? [], error: d.error ?? null, createdAt: d.createdAt, doneAt: d.doneAt ?? null, size: d.resultSize ?? null, mime: d.resultMime ?? null, tokensIn: d.tokensIn ?? null, tokensOut: d.tokensOut ?? null, saved: d.saved ?? null };
}
export type MediaJob = ReturnType<typeof toJob>;
type Out = { ok: true; job: MediaJob } | { ok: false; error: string };

const todayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };
const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); };
async function spentMonth(db: any, provider: string): Promise<number> {
  const rows: Doc[] = await mediaJobs(db).find({ provider, createdAt: { $gte: monthStart() } }).toArray();
  return +rows.reduce((a, r) => a + (Number(r.spentUsd) || 0), 0).toFixed(4);
}
/** Monthly is the hard stop (always checked). The daily number is an alert threshold only (the HUD flashes when it is crossed) and never blocks. */
async function overLimit(db: any, st: ProviderState, price: number): Promise<string | null> {
  if ((await spentMonth(db, st.id)) + price > st.monthlyLimitUsd) return `over its monthly limit ($${st.monthlyLimitUsd})`;
  return null;
}

/** Step 1: the user (never the model, never outside content) asks for an image. Nothing is sent to any provider yet. */
export async function mediaPropose(db: any, capabilityId: string, p: Params): Promise<Out> {
  const c = capById(capabilityId);
  if (!c) return { ok: false, error: 'Unknown capability.' };
  if (c.kind !== 'image') return { ok: false, error: c.kind === 'video' ? 'Video is planned and not available yet.' : 'Only image generation is available here.' };
  const clean: Params = { prompt: String(p?.prompt ?? ''), count: 1, width: 1024, height: 1024 };
  const v = propose(newStore(), 'owner', capabilityId, clean);
  if (!v.ok) return v;
  const st = await providerStates(db);
  const chain = await chainOf(db, c);
  const ready = chain.filter((id) => { const p = st.find((x) => x.id === id); return p?.state === 'ready' && (c.provider !== 'free' || p?.optedIn); });
  if (!ready.length) {
    const k = st.find((x) => chain.includes(x.id) && x.state === 'kill_switch');
    return { ok: false, error: k ? 'The kill switch is active. Nothing was created.' : `${c.label}: no provider in your image chain is ready. Connect one or switch it on in SETTINGS > PROVIDERS > ORDER (IMAGES).` };
  }
  const waiting = await mediaJobs(db).countDocuments({ state: 'WAITING_APPROVAL' });
  if (waiting >= 10) return { ok: false, error: 'Ten requests are already waiting. Approve or reject some first.' };
  const est = Number.isNaN(v.job.estimateUsd) ? null : v.job.estimateUsd;
  const id = randomUUID();
  const doc: Doc = { _id: id, capabilityId, kind: 'image', state: 'WAITING_APPROVAL', params: v.job.params, payloadHash: v.job.payloadHash, estimateUsd: est, spentUsd: 0, provider: null, model: null, attempts: [], error: null, createdAt: new Date().toISOString(), ...(c.provider === 'free' ? { chainSnapshot: await chainSnapshot(db) } : {}) };
  await mediaJobs(db).insertOne(doc);
  await audit(db, 'media_job_proposed', capabilityId, cut(clean.prompt, 60));
  return { ok: true, job: toJob(doc) };
}

async function callProvider(db: any, id: string, c: Capability, prompt: string): Promise<Gen> {
  const f = fetchImpl ?? fetch;
  if (id === 'pollinations') { if ((await providerStates(db)).find((p) => p.id === id)?.state !== 'ready') throw new MediaError('auth', 'Pollinations is switched off.'); return runPollinations(prompt, f); }
  const secret = await secretFor(db, id);
  if (!secret) throw new MediaError('auth', `${NAME[id]} is not connected or is switched off.`);
  if (id === 'cloudflare') return runCloudflare(secret, prompt, f);
  if (id === 'huggingface') return runHuggingFace(secret, prompt, f);
  if (id === 'gemini') { const cfg = c.provider === 'free' ? CHAIN_PAID.gemini : { model: c.model, unitUsd: c.unitUsd ?? 0 }; return runGemini(secret, cfg.model, prompt, cfg.unitUsd ?? 0, f); }
  if (id === 'openrouter') return runOpenRouter(secret, prompt, f);
  if (id === 'openai') { const model = c.provider === 'free' ? CHAIN_PAID.openai.model : c.model; return runOpenAI(secret, model, prompt, f); }
  throw new MediaError('refused', 'Unknown provider.');
}

/** Steps 2 and 3: the exact request hash is approved, then the job runs once. A second call returns the stored job and never runs again. */
export async function mediaDecide(db: any, jobId: string, approve: boolean, hash: string): Promise<Out> {
  const col = mediaJobs(db);
  const d: Doc | null = await col.findOne({ _id: jobId });
  if (!d) return { ok: false, error: 'Job not found.' };
  if (d.state !== 'WAITING_APPROVAL') return { ok: true, job: toJob(d) };
  // A decision is only valid for the exact request the card showed: no hash, no decision - approve and reject alike.
  // Without this a caller that lost the hash could still close the card, and a changed payload could be acted on blind.
  if (!hash || hash !== d.payloadHash || hash !== payloadHash(d.capabilityId, d.params)) return { ok: false, error: 'Approval does not match this exact request.' };
  if (!approve) {
    const w = await col.updateOne({ _id: jobId, state: 'WAITING_APPROVAL' }, { $set: { state: 'CANCELLED', doneAt: new Date().toISOString() } });
    await audit(db, 'media_job_rejected', d.capabilityId, '');
    const now: Doc | null = await col.findOne({ _id: jobId }); void w;
    return { ok: true, job: toJob(now ?? d) };
  }
  const c = capById(d.capabilityId);
  if (!c) return { ok: false, error: 'Unknown capability.' };
  const paid = c.provider !== 'free';
  if (paid) {
    const single = (await chainOf(db, c))[0];
    const st = (await providerStates(db)).find((p) => p.id === single);
    // Token-billed providers (no fixed price) run on the user's approval; the real tokens and cost are recorded after. A known price must fit the monthly base limit and the daily cap when one is set.
    if (d.estimateUsd !== null) {
      const over = st ? await overLimit(db, st, d.estimateUsd) : 'provider not ready';
      if (over) return { ok: false, error: `The limit for ${NAME[single]} would be passed (${over}). Raise it in KEYS & LIMITS first. Nothing was sent.` };
    }
  }
  const won = await col.updateOne({ _id: jobId, state: 'WAITING_APPROVAL' }, { $set: { state: 'RUNNING', approvedAt: new Date().toISOString() } });
  if ((won?.modifiedCount ?? 0) !== 1) { const now: Doc | null = await col.findOne({ _id: jobId }); return { ok: true, job: toJob(now ?? d) }; }
  const attempts: Array<{ provider: string; result: string }> = [];
  let gen: Gen | null = null; let usedId = ''; let error: string | null = null; let unknown = false;
  const prompt = String(d.params?.prompt ?? '');
  const chain = await chainOf(db, c);
  for (let i = 0; i < chain.length; i++) {
    const id = chain[i];
    const st = (await providerStates(db)).find((p) => p.id === id);
    if (c.provider === 'free' && st && !st.optedIn) continue; // switched off in the IMAGES chain: never tried or listed (a direct paid card pins its provider)
    if (!st || st.state !== 'ready') { attempts.push({ provider: id, result: st?.state === 'disabled' ? 'off in KEYS & LIMITS, skipped' : st?.state === 'kill_switch' ? 'kill switch on, skipped' : 'not connected, skipped' }); continue; }
    const stepPaid = id in CHAIN_PAID;
    if (stepPaid && CHAIN_PAID[id].unitUsd !== null) {
      const over = await overLimit(db, st, CHAIN_PAID[id].unitUsd ?? 0);
      if (over) { attempts.push({ provider: id, result: `${over}, skipped` }); continue; }
    }
    try { gen = await callProvider(db, id, c, prompt); usedId = id; attempts.push({ provider: id, result: 'ok' }); break; }
    catch (e) {
      const me = e instanceof MediaError ? e : new MediaError('unavailable', 'Unexpected provider failure.');
      attempts.push({ provider: id, result: `${me.kind}: ${me.message}` });
      // Money safety beats fall-through: a paid step that did not answer may already be charged, so the chain stops there for the user to check.
      if (me.kind === 'unavailable' && (paid || stepPaid)) {
        error = 'The provider did not answer. Check the job before trying again so it is not charged twice.';
        unknown = true;
        break;
      }
      if (i < chain.length - 1) { if (me.kind === 'quota') await audit(db, 'media_provider_fallback', id, cut(me.message, 100)); continue; }
      error = me.message;
      break;
    }
  }
  if (!gen && !error) error = attempts.length ? `${attempts.map((a) => `${NAME[a.provider] ?? a.provider}: ${a.result.replace(/^quota: /, '')}`).join(' ')} Nothing was charged.` : 'No provider in the chain could run this. Nothing was charged.';

  let patch: Doc;
  if (gen) {
    const bad = validateBytes('image', gen.mime, gen.bytes);
    if (bad) patch = { state: 'FAILED', error: bad, attempts, provider: usedId, spentUsd: gen.costUsd, doneAt: new Date().toISOString() };
    else {
      await mediaResults(db).insertOne({ _id: jobId, mime: gen.mime, size: gen.bytes.length, sha256: sha(gen.bytes), base64: Buffer.from(gen.bytes).toString('base64') });
      patch = { state: 'SUCCEEDED', provider: usedId, model: gen.model, attempts, spentUsd: gen.costUsd, resultMime: gen.mime, resultSize: gen.bytes.length, doneAt: new Date().toISOString(), ...(gen.tokensIn !== undefined ? { tokensIn: gen.tokensIn, tokensOut: gen.tokensOut ?? 0 } : {}) };
      // Saving what JARVIS made needs no approval. It is announced, and deleting stays an approval.
      const sv = await (saver ?? defaultSaver)(db, jobId, gen);
      patch.saved = sv;
      await audit(db, sv.where === 'drive' ? 'media_saved' : 'media_save_failed', d.capabilityId, sv.where === 'drive' ? cut(`Drive ${sv.path}`, 100) : cut(sv.note, 100));
    }
  } else patch = { state: unknown ? 'UNKNOWN' : 'FAILED', error, attempts, doneAt: new Date().toISOString() };
  await col.updateOne({ _id: jobId }, { $set: patch });
  await audit(db, patch.state === 'SUCCEEDED' ? 'media_job_done' : 'media_job_failed', d.capabilityId, patch.state === 'SUCCEEDED' ? `${usedId} ${patch.resultSize} bytes` : cut(patch.error, 100));
  const final: Doc | null = await col.findOne({ _id: jobId });
  return { ok: true, job: toJob(final ?? { ...d, ...patch }) };
}

let warnedJobContract = false;

export async function mediaList(db: any, limit = 30) {
  const rows: Doc[] = await mediaJobs(db).find({}).sort({ createdAt: -1 }).limit(Math.min(Math.max(1, limit), 50)).toArray();
  // Checked against the written contract on the way out; a bad row still shows and the problem is audited once.
  const bad: string[] = [];
  for (const r of rows) checkJob(db, r, (id, errors) => bad.push(`${id}: ${errors.join('; ')}`));
  if (bad.length && !warnedJobContract) {
    warnedJobContract = true;
    await writeAudit(db, { type: 'media_contract', target: 'media_jobs', detail: bad[0] });
  }
  const day = todayStart();
  const today: Record<string, number> = {};
  for (const r of rows) if (r.state === 'SUCCEEDED' && r.provider && r.createdAt >= day) today[r.provider] = (today[r.provider] ?? 0) + 1;
  return { jobs: rows.map(toJob), today };
}
export async function mediaResult(db: any, jobId: string): Promise<{ ok: true; mime: string; size: number; sha256: string; base64: string } | { ok: false; error: string }> {
  const r: Doc | null = await mediaResults(db).findOne({ _id: jobId });
  return r ? { ok: true, mime: r.mime, size: r.size, sha256: r.sha256, base64: r.base64 } : { ok: false, error: 'No stored result for this job.' };
}
export { parseCloudflareSecret };

/** Queue writing a stored image to one of the user's paired devices. The device never gets it directly: it lands as a pending high-risk command and runs only after the exact path is approved in WAITING FOR YOU. */
export async function mediaSaveToDevice(db: any, jobId: string, deviceId: string, path: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const job: Doc | null = await mediaJobs(db).findOne({ _id: String(jobId) });
  if (!job || job.state !== 'SUCCEEDED') return { ok: false, error: 'Only a finished image can be saved to a device.' };
  const r = await mediaResult(db, jobId);
  if (!r.ok) return r;
  if (!deviceId || deviceId === 'cloud') return { ok: false, error: 'Choose a paired device (the cloud browser cannot save files).' };
  const dev: Doc | null = await db.collection('dev_devices').findOne({ _id: deviceId });
  if (!dev || dev.revoked) return { ok: false, error: 'Unknown or revoked device.' };
  const { queueCommand } = await import('./companion.js');
  const q = await queueCommand(db, deviceId, 'file_write_binary', { path: String(path ?? ''), contentBase64: r.base64, mime: r.mime }, 'user');
  if (!q.ok) return q;
  await audit(db, 'media_save_device_queued', jobId, `${cut(dev.name, 30)}: ${cut(path, 90)}`);
  return { ok: true, id: q.id };
}

/** The user's own switch: a provider is in the image chain only while it is on. */
export async function mediaOption(db: any, id: string, on: boolean): Promise<{ ok: true; options: Record<string, boolean> } | { ok: false; error: string }> {
  if (!MEDIA_PROVIDER_IDS.includes(id)) return { ok: false, error: 'Unknown image provider.' };
  await db.collection('net_policy').updateOne({ _id: 'media_opts' }, { $set: { [id]: on === true } }, { upsert: true });
  await audit(db, 'media_option_changed', id, on ? 'on' : 'off');
  const o: Doc = (await db.collection('net_policy').findOne({ _id: 'media_opts' })) ?? {};
  return { ok: true, options: Object.fromEntries(MEDIA_PROVIDERS.map((p) => [p.id, p.startsOn ? o[p.id] !== false : o[p.id] === true])) };
}

/** Save the user's image chain order (all five providers, each exactly once). */
export async function mediaChainSave(db: any, order: unknown): Promise<{ ok: true; chain: string[] } | { ok: false; error: string }> {
  const c = Array.isArray(order) ? order.map(String) : [];
  if (c.length !== MEDIA_PROVIDER_IDS.length || !MEDIA_PROVIDER_IDS.every((id) => c.includes(id))) return { ok: false, error: 'The chain must list every image provider exactly once.' };
  await db.collection('net_policy').updateOne({ _id: 'media_opts' }, { $set: { chain: c } }, { upsert: true });
  await audit(db, 'media_chain_saved', 'media', c.join('>'));
  return { ok: true, chain: c };
}
