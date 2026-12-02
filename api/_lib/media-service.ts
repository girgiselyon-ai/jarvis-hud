// Media jobs backed by the app database: propose, approve the exact payload, run, store the result. Real providers are used only with the
// owner's own saved key, only after an approval of this exact request, and the free chain never reaches a provider with a fixed price.
import { randomUUID, createHash } from 'node:crypto';
import { masterKey, openSecret } from './brain.js';
import { CAPABILITIES, newStore, propose, validateBytes, payloadHash, type Capability, type Params } from './media-jobs.js';
import { MediaError, runCloudflare, runGemini, runHuggingFace, runOpenAI, parseCloudflareSecret, type Gen } from './media-providers.js';

type Doc = Record<string, any>;
export const MEDIA_PROVIDER_IDS = ['cloudflare', 'huggingface', 'gemini', 'openai'] as const;
export const MEDIA_PROVIDERS: Array<{ id: string; name: string; tier: 'free' | 'paid'; docs: string; keyHelp: string }> = [
  { id: 'cloudflare', name: 'Cloudflare Workers AI', tier: 'free', docs: 'https://developers.cloudflare.com/workers-ai/platform/pricing/', keyHelp: 'Paste ACCOUNT_ID:API_TOKEN (a Workers AI token). Free: 10,000 neurons a day.' },
  { id: 'huggingface', name: 'Hugging Face', tier: 'free', docs: 'https://huggingface.co/docs/inference-providers/pricing', keyHelp: 'Paste your HF access token. The official page lists no free credits for free accounts: an account with credits can be billed.' },
  { id: 'gemini', name: 'Google Gemini (paid images)', tier: 'paid', docs: 'https://ai.google.dev/gemini-api/docs/pricing', keyHelp: 'Your own Gemini API key. Image models have no free tier: the key needs billing.' },
  { id: 'openai', name: 'OpenAI (paid images)', tier: 'paid', docs: 'https://platform.openai.com/docs/pricing', keyHelp: 'Your own OpenAI API key. Billed by tokens.' },
];
const NAME: Record<string, string> = Object.fromEntries(MEDIA_PROVIDERS.map((p) => [p.id, p.name]));
const FREE_CHAIN = ['cloudflare', 'huggingface'] as const;
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const cut = (s: unknown, n = 80) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

let fetchImpl: typeof fetch | undefined;
/** Tests only. */
export function setMediaFetch(f: typeof fetch | undefined): void { fetchImpl = f; }

async function audit(db: any, type: string, target: string, detail = ''): Promise<void> {
  try { await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) }); } catch { /* the audit never blocks a job */ }
}

export interface ProviderState { id: string; name: string; tier: 'free' | 'paid'; docs: string; keyHelp: string; connected: boolean; enabled: boolean; last4: string | null; state: 'ready' | 'needs_connection' | 'disabled' | 'kill_switch'; dailyLimitUsd: number }
export async function providerStates(db: any): Promise<ProviderState[]> {
  const gl: Doc | null = await db.collection('net_policy').findOne({ _id: 'global' });
  const out: ProviderState[] = [];
  for (const p of MEDIA_PROVIDERS) {
    const [cred, pol]: [Doc | null, Doc | null] = await Promise.all([db.collection('net_credentials').findOne({ _id: p.id }), db.collection('net_policy').findOne({ _id: p.id })]);
    const enabled = !!pol?.enabled && pol?.mode !== 'mock';
    const connected = !!cred && cred.status !== 'failed';
    out.push({ ...p, connected, enabled, last4: cred?.last4 ?? null, dailyLimitUsd: Number(pol?.dailySpendLimitUsd ?? 0), state: gl?.killSwitch?.active ? 'kill_switch' : !cred ? 'needs_connection' : !enabled || !connected ? 'disabled' : 'ready' });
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
/** The provider ids a capability needs, in order. */
const chainOf = (c: Capability): string[] => (c.provider === 'free' ? [...FREE_CHAIN] : c.provider === 'google' ? ['gemini'] : c.provider === 'openai' ? ['openai'] : []);

export async function mediaCatalogLive(db: any) {
  const st = await providerStates(db);
  return CAPABILITIES.map((c) => {
    const chain = chainOf(c);
    const ready = c.mock || chain.some((id) => st.find((p) => p.id === id)?.state === 'ready');
    const availability = c.mock ? c.availability : c.availability === 'PLANNED' ? 'PLANNED' : ready ? 'AVAILABLE' : 'NEEDS_CONNECTION';
    return { id: c.id, kind: c.kind, label: c.label, availability, mock: c.mock, unitUsd: c.unitUsd, unit: c.unit, note: c.note, source: c.source, chain: chain.map((id) => NAME[id] ?? id), paid: !c.mock && c.provider !== 'free' };
  });
}

function toJob(d: Doc) {
  return { id: String(d._id), capabilityId: d.capabilityId, kind: d.kind, state: d.state, prompt: d.params?.prompt ?? '', payloadHash: d.payloadHash, estimateUsd: d.estimateUsd ?? null, spentUsd: d.spentUsd ?? 0, provider: d.provider ?? null, model: d.model ?? null, attempts: d.attempts ?? [], error: d.error ?? null, createdAt: d.createdAt, doneAt: d.doneAt ?? null, mock: !!d.mock, size: d.resultSize ?? null, mime: d.resultMime ?? null };
}
export type MediaJob = ReturnType<typeof toJob>;
type Out = { ok: true; job: MediaJob } | { ok: false; error: string };

const todayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };
async function spentToday(db: any, provider: string): Promise<number> {
  const rows: Doc[] = await db.collection('media_jobs').find({ provider, createdAt: { $gte: todayStart() } }).toArray();
  return +rows.reduce((a, r) => a + (Number(r.spentUsd) || 0), 0).toFixed(4);
}

/** Step 1: the user (never the model, never outside content) asks for an image. Nothing is sent to any provider yet. */
export async function mediaPropose(db: any, capabilityId: string, p: Params): Promise<Out> {
  const c = capById(capabilityId);
  if (!c) return { ok: false, error: 'Unknown capability.' };
  if (c.kind !== 'image') return { ok: false, error: c.kind === 'video' ? 'Video is planned and not available yet.' : 'Only image generation is available here.' };
  const clean: Params = { prompt: String(p?.prompt ?? ''), count: 1, ...(c.mock ? {} : { width: 1024, height: 1024 }) };
  const v = propose(newStore(), 'owner', capabilityId, clean);
  if (!v.ok) return v;
  const st = await providerStates(db);
  if (!c.mock) {
    const chain = chainOf(c);
    const ready = chain.filter((id) => st.find((x) => x.id === id)?.state === 'ready');
    if (!ready.length) {
      const k = st.find((x) => chain.includes(x.id) && x.state === 'kill_switch');
      return { ok: false, error: k ? 'The kill switch is active. Nothing was created.' : `${c.label} is not connected. Connect a provider in the MEDIA tab first.` };
    }
  }
  const waiting = await db.collection('media_jobs').countDocuments({ state: 'WAITING_APPROVAL' });
  if (waiting >= 10) return { ok: false, error: 'Ten requests are already waiting. Approve or reject some first.' };
  const est = Number.isNaN(v.job.estimateUsd) ? null : v.job.estimateUsd;
  const id = randomUUID();
  const doc: Doc = { _id: id, capabilityId, kind: 'image', state: 'WAITING_APPROVAL', params: v.job.params, payloadHash: v.job.payloadHash, estimateUsd: est, spentUsd: 0, provider: null, model: null, attempts: [], error: null, mock: c.mock, createdAt: new Date().toISOString() };
  await db.collection('media_jobs').insertOne(doc);
  await audit(db, 'media_job_proposed', capabilityId, cut(clean.prompt, 60));
  return { ok: true, job: toJob(doc) };
}

async function callProvider(db: any, id: string, c: Capability, prompt: string): Promise<Gen> {
  const secret = await secretFor(db, id);
  if (!secret) throw new MediaError('auth', `${NAME[id]} is not connected or is switched off.`);
  const f = fetchImpl ?? fetch;
  if (id === 'cloudflare') return runCloudflare(secret, prompt, f);
  if (id === 'huggingface') return runHuggingFace(secret, prompt, f);
  if (id === 'gemini') return runGemini(secret, c.model, prompt, c.unitUsd ?? 0, f);
  if (id === 'openai') return runOpenAI(secret, c.model, prompt, f);
  throw new MediaError('refused', 'Unknown provider.');
}

/** Steps 2 and 3: the exact request hash is approved, then the job runs once. A second call returns the stored job and never runs again. */
export async function mediaDecide(db: any, jobId: string, approve: boolean, hash: string): Promise<Out> {
  const col = db.collection('media_jobs');
  const d: Doc | null = await col.findOne({ _id: jobId });
  if (!d) return { ok: false, error: 'Job not found.' };
  if (d.state !== 'WAITING_APPROVAL') return { ok: true, job: toJob(d) };
  if (!approve) {
    const w = await col.updateOne({ _id: jobId, state: 'WAITING_APPROVAL' }, { $set: { state: 'CANCELLED', doneAt: new Date().toISOString() } });
    await audit(db, 'media_job_rejected', d.capabilityId, '');
    const now: Doc | null = await col.findOne({ _id: jobId }); void w;
    return { ok: true, job: toJob(now ?? d) };
  }
  const c = capById(d.capabilityId);
  if (!c) return { ok: false, error: 'Unknown capability.' };
  if (hash !== d.payloadHash || hash !== payloadHash(d.capabilityId, d.params)) return { ok: false, error: 'Approval does not match this exact request.' };
  const paid = !c.mock && c.provider !== 'free';
  if (paid) {
    if (d.estimateUsd === null) return { ok: false, error: 'No fixed price is known for this request, so it cannot be approved.' };
    const st = (await providerStates(db)).find((p) => p.id === chainOf(c)[0]);
    const spent = await spentToday(db, chainOf(c)[0]);
    if (!st || st.dailyLimitUsd < spent + d.estimateUsd) return { ok: false, error: `The daily limit for ${NAME[chainOf(c)[0]]} ($${st?.dailyLimitUsd ?? 0}) would be passed. Raise it in the provider limits first. Nothing was sent.` };
  }
  const won = await col.updateOne({ _id: jobId, state: 'WAITING_APPROVAL' }, { $set: { state: 'RUNNING', approvedAt: new Date().toISOString() } });
  if ((won?.modifiedCount ?? 0) !== 1) { const now: Doc | null = await col.findOne({ _id: jobId }); return { ok: true, job: toJob(now ?? d) }; }
  const attempts: Array<{ provider: string; result: string }> = [];
  let gen: Gen | null = null; let usedId = ''; let error: string | null = null; let unknown = false;
  const prompt = String(d.params?.prompt ?? '');
  if (c.mock) {
    const { mockPng } = await import('./media-jobs.js');
    gen = { mime: 'image/png', bytes: mockPng(128, 128, d.payloadHash), costUsd: 0, model: 'mock-1' }; usedId = 'local';
  } else {
    const chain = chainOf(c);
    for (let i = 0; i < chain.length; i++) {
      const id = chain[i];
      const st = (await providerStates(db)).find((p) => p.id === id);
      if (!st || st.state !== 'ready') { attempts.push({ provider: id, result: 'not connected, skipped' }); continue; }
      try { gen = await callProvider(db, id, c, prompt); usedId = id; attempts.push({ provider: id, result: 'ok' }); break; }
      catch (e) {
        const me = e instanceof MediaError ? e : new MediaError('unavailable', 'Unexpected provider failure.');
        attempts.push({ provider: id, result: `${me.kind}: ${me.message}` });
        if (me.kind === 'quota' && i < chain.length - 1) { await audit(db, 'media_provider_fallback', id, cut(me.message, 100)); continue; }
        error = me.kind === 'unavailable' && paid ? 'The provider did not answer. Check the job before trying again so it is not charged twice.' : me.message;
        unknown = me.kind === 'unavailable' && paid;
        break;
      }
    }
    if (!gen && !error) error = attempts.length ? `${attempts.map((a) => `${NAME[a.provider] ?? a.provider}: ${a.result.replace(/^quota: /, '')}`).join(' ')} Nothing was charged.` : 'No provider in the chain could run this. Nothing was charged.';
  }
  let patch: Doc;
  if (gen) {
    const bad = validateBytes('image', gen.mime, gen.bytes);
    if (bad) patch = { state: 'FAILED', error: bad, attempts, provider: usedId, spentUsd: gen.costUsd, doneAt: new Date().toISOString() };
    else {
      await db.collection('media_results').insertOne({ _id: jobId, mime: gen.mime, size: gen.bytes.length, sha256: sha(gen.bytes), base64: Buffer.from(gen.bytes).toString('base64') });
      patch = { state: 'SUCCEEDED', provider: usedId, model: gen.model, attempts, spentUsd: gen.costUsd, resultMime: gen.mime, resultSize: gen.bytes.length, doneAt: new Date().toISOString() };
    }
  } else patch = { state: unknown ? 'UNKNOWN' : 'FAILED', error, attempts, doneAt: new Date().toISOString() };
  await col.updateOne({ _id: jobId }, { $set: patch });
  await audit(db, patch.state === 'SUCCEEDED' ? 'media_job_done' : 'media_job_failed', d.capabilityId, patch.state === 'SUCCEEDED' ? `${usedId} ${patch.resultSize} bytes` : cut(patch.error, 100));
  const final: Doc | null = await col.findOne({ _id: jobId });
  return { ok: true, job: toJob(final ?? { ...d, ...patch }) };
}

export async function mediaList(db: any, limit = 30) {
  const rows: Doc[] = await db.collection('media_jobs').find({}).sort({ createdAt: -1 }).limit(Math.min(Math.max(1, limit), 50)).toArray();
  const day = todayStart();
  const today: Record<string, number> = {};
  for (const r of rows) if (r.state === 'SUCCEEDED' && r.provider && r.createdAt >= day) today[r.provider] = (today[r.provider] ?? 0) + 1;
  return { jobs: rows.map(toJob), today };
}
export async function mediaResult(db: any, jobId: string): Promise<{ ok: true; mime: string; size: number; sha256: string; base64: string } | { ok: false; error: string }> {
  const r: Doc | null = await db.collection('media_results').findOne({ _id: jobId });
  return r ? { ok: true, mime: r.mime, size: r.size, sha256: r.sha256, base64: r.base64 } : { ok: false, error: 'No stored result for this job.' };
}
export { parseCloudflareSecret };
