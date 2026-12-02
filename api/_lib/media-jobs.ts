// Step 4/5 code (local, UNCONNECTED): a provider-neutral job layer for image, audio and video generation.
// Nothing here calls a real provider, uses a key, or spends money, and there is no mock provider: a job on an unconnected
// capability fails closed with an honest 'not connected' state. Real providers are listed as NEEDS_CONNECTION descriptors
// with the official prices we read, so the numbers can be approved before anything is wired.
// Rules enforced in code: exact-payload approval with a cost ceiling, budget reserve before dispatch, one job id = one generation
// (retry returns the same job, never a second charge), byte validation, honest states, owner scoping.
import { createHash, randomUUID } from 'node:crypto';

export type MediaKind = 'image' | 'audio' | 'video';
export type JobState = 'PROPOSED' | 'WAITING_APPROVAL' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN';
export type Availability = 'AVAILABLE' | 'NEEDS_CONNECTION' | 'NEEDS_PAID_ACCESS' | 'PLANNED' | 'DISABLED' | 'UNAVAILABLE';

export interface Capability {
  id: string; kind: MediaKind; label: string; provider: string; model: string; availability: Availability;
  /** USD per unit for the ceiling check; null when the official page gives no fixed number */
  unitUsd: number | null; unit: string; source: string; note?: string;
}
/** Prices read from the official pages on 2026-11-30. NEEDS_PAID_ACCESS means the provider lists no free tier for it. */
export const CAPABILITIES: Capability[] = [
  { id: 'gemini-3.1-flash-lite-image', kind: 'image', label: 'Gemini 3.1 Flash Lite Image', provider: 'google', model: 'gemini-3.1-flash-lite-image', availability: 'NEEDS_PAID_ACCESS', unitUsd: 0.0336, unit: '1K image', source: 'https://ai.google.dev/gemini-api/docs/pricing', note: 'No free tier. Needs a Gemini API key with billing.' },
  { id: 'gemini-nano-banana-2.1', kind: 'image', label: 'Gemini Nano Banana 2.1', provider: 'google', model: 'gemini-nano-banana-2.1', availability: 'NEEDS_PAID_ACCESS', unitUsd: 0.0336, unit: '1K image', source: 'https://ai.google.dev/gemini-api/docs/pricing', note: '2K is $0.0504 and 4K is $0.113.' },
  { id: 'openai-gpt-image-1-mini', kind: 'image', label: 'OpenAI gpt-image-1-mini', provider: 'openai', model: 'gpt-image-1-mini', availability: 'NEEDS_CONNECTION', unitUsd: null, unit: 'image', source: 'https://developers.openai.com/api/docs/pricing', note: 'Priced per token ($2.50 in / $8 out per 1M), no fixed price per image on the page.' },
  { id: 'free-image', kind: 'image', label: 'Free image (Cloudflare first, then your chosen options)', provider: 'free', model: 'flux-1-schnell', availability: 'NEEDS_CONNECTION', unitUsd: 0, unit: 'image', source: 'https://developers.cloudflare.com/workers-ai/platform/pricing/', note: 'Cloudflare gives 10,000 free neurons a day. When it says the daily quota is used, the options you switched on are tried next: Pollinations (free, public prompts, logo) and Hugging Face (lists no free credits for free accounts, can bill an account that has credits).' },
  { id: 'openai-gpt-image-2.6-flare', kind: 'image', label: 'OpenAI GPT-Image-2.6 Flare', provider: 'openai', model: 'gpt-image-2.6-flare', availability: 'NEEDS_CONNECTION', unitUsd: null, unit: 'image', source: 'https://platform.openai.com/docs/pricing', note: 'OpenAI bills by tokens and the official page gives no fixed price per image. The real tokens and cost are shown after it runs.' },
  { id: 'real-video', kind: 'video', label: 'Video provider', provider: 'none', model: '-', availability: 'PLANNED', unitUsd: null, unit: 'second', source: 'https://ai.google.dev/gemini-api/docs/video', note: 'Google reports the Veo 3.1 Preview shutdown. No provider chosen. Not offered.' },
];

export interface Params { prompt: string; width?: number; height?: number; seconds?: number; count?: number }
export interface Job {
  id: string; ownerId: string; capabilityId: string; kind: MediaKind; state: JobState; params: Params; payloadHash: string;
  estimateUsd: number; ceilingUsd: number | null; approved: boolean; spentUsd: number; providerJobId: string | null;
  result: { mime: string; size: number; sha256: string; base64: string } | null; error: string | null; createdAt: string;
}
export interface Store { jobs: Map<string, Job>; reserved: Map<string, number>; dailyCapUsd: number }
export const newStore = (dailyCapUsd = 0): Store => ({ jobs: new Map(), reserved: new Map(), dailyCapUsd });

const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
export const payloadHash = (capabilityId: string, p: Params) => sha(JSON.stringify([capabilityId, p.prompt, p.width ?? null, p.height ?? null, p.seconds ?? null, p.count ?? 1]));
const cap = (id: string) => CAPABILITIES.find((c) => c.id === id);
type Err = { ok: false; error: string };
const fail = (error: string): Err => ({ ok: false, error });

/** Step 1: propose. Shows the price before anything can run. No approval yet. */
export function propose(store: Store, ownerId: string, capabilityId: string, p: Params): { ok: true; job: Job } | Err {
  const c = cap(capabilityId);
  if (!c) return fail('Unknown capability.');
  if (!ownerId) return fail('Owner required.');
  if (!p || typeof p.prompt !== 'string' || !p.prompt.trim() || p.prompt.length > 2000) return fail('A prompt of 1 to 2000 characters is required.');
  const count = p.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 4) return fail('Count must be 1 to 4.');
  if (c.kind === 'image' && ((p.width ?? 1024) > 4096 || (p.height ?? 1024) > 4096)) return fail('Image size is above 4096 px.');
  if (c.kind !== 'image' && !(p.seconds && p.seconds > 0 && p.seconds <= 60)) return fail('Seconds must be 1 to 60.');
  if (c.availability === 'PLANNED' || c.availability === 'DISABLED' || c.availability === 'UNAVAILABLE') return fail(`${c.label} is ${c.availability}.`);
  const units = c.kind === 'image' ? count : (p.seconds as number) * count;
  const est = c.unitUsd === null ? NaN : +(c.unitUsd * units).toFixed(4);
  const job: Job = { id: randomUUID(), ownerId, capabilityId, kind: c.kind, state: 'WAITING_APPROVAL', params: { ...p, count }, payloadHash: payloadHash(capabilityId, { ...p, count }), estimateUsd: est, ceilingUsd: null, approved: false, spentUsd: 0, providerJobId: null, result: null, error: null, createdAt: new Date().toISOString() };
  store.jobs.set(job.id, job);
  return { ok: true, job };
}

/** Step 2: the user approves this exact payload hash with a ceiling. Anything else is refused. */
export function approve(store: Store, ownerId: string, jobId: string, hash: string, ceilingUsd: number): { ok: true; job: Job } | Err {
  const j = store.jobs.get(jobId);
  if (!j || j.ownerId !== ownerId) return fail('Job not found.');
  if (j.state !== 'WAITING_APPROVAL') return fail(`Job is ${j.state}.`);
  if (hash !== j.payloadHash) return fail('Approval does not match this exact request.');
  if (!(ceilingUsd >= 0) || !Number.isFinite(ceilingUsd)) return fail('A cost ceiling is required.');
  if (Number.isNaN(j.estimateUsd)) return fail('No fixed price is known for this request, so it cannot be approved.');
  if (j.estimateUsd > ceilingUsd) return fail(`The estimate ($${j.estimateUsd}) is above the ceiling you approved ($${ceilingUsd}).`);
  j.approved = true; j.ceilingUsd = ceilingUsd;
  return { ok: true, job: j };
}

export interface Provider { run(job: Job): Promise<{ providerJobId: string; mime: string; bytes: Uint8Array; costUsd: number }> }
const REAL_PROVIDERS: Record<string, Provider | undefined> = {}; // intentionally empty: no real provider is wired

/** Step 3: dispatch. Reserves budget first, never runs an unapproved or unconnected job, and is idempotent per job id. */
export async function dispatch(store: Store, ownerId: string, jobId: string): Promise<{ ok: true; job: Job } | Err> {
  const j = store.jobs.get(jobId);
  if (!j || j.ownerId !== ownerId) return fail('Job not found.');
  if (j.state === 'SUCCEEDED' || j.state === 'RUNNING') return { ok: true, job: j }; // retry returns the same job, no second generation
  if (j.state !== 'WAITING_APPROVAL' || !j.approved || j.ceilingUsd === null) return fail('Not approved.');
  const c = cap(j.capabilityId)!;
  const provider = REAL_PROVIDERS[c.provider];
  if (!provider || c.availability !== 'AVAILABLE') { j.state = 'FAILED'; j.error = `${c.label} is not connected. Nothing was sent and nothing was charged.`; return { ok: true, job: j }; }
  const used = store.reserved.get(ownerId) ?? 0;
  if (used + j.estimateUsd > store.dailyCapUsd) { j.state = 'FAILED'; j.error = 'The daily budget would be exceeded. Nothing was sent.'; return { ok: true, job: j }; }
  store.reserved.set(ownerId, used + j.estimateUsd);
  j.state = 'RUNNING';
  try {
    const r = await provider.run(j);
    const bad = validateBytes(j.kind, r.mime, r.bytes);
    if (bad) { j.state = 'FAILED'; j.error = bad; j.spentUsd = r.costUsd; return { ok: true, job: j }; }
    if (r.costUsd > j.ceilingUsd) { j.state = 'FAILED'; j.error = 'Actual cost went above the approved ceiling. The result was discarded.'; j.spentUsd = r.costUsd; return { ok: true, job: j }; }
    j.providerJobId = r.providerJobId; j.spentUsd = r.costUsd;
    j.result = { mime: r.mime, size: r.bytes.length, sha256: sha(r.bytes), base64: Buffer.from(r.bytes).toString('base64') };
    j.state = 'SUCCEEDED';
  } catch (e) { j.state = 'UNKNOWN'; j.error = 'The provider did not answer. Check the job status before trying again, so the same job is not charged twice.'; }
  return { ok: true, job: j };
}
export function cancel(store: Store, ownerId: string, jobId: string): { ok: true; job: Job } | Err {
  const j = store.jobs.get(jobId);
  if (!j || j.ownerId !== ownerId) return fail('Job not found.');
  if (j.state !== 'WAITING_APPROVAL') return fail(`Job is ${j.state} and cannot be cancelled here.`);
  j.state = 'CANCELLED'; return { ok: true, job: j };
}

/** Bytes are checked, not trusted: magic numbers must match the claimed type. */
export function validateBytes(kind: MediaKind, mime: string, b: Uint8Array): string | null {
  if (!b.length) return 'Empty result.';
  if (b.length > 25_000_000) return 'Result is too large.';
  const head = (n: number) => Array.from(b.slice(0, n));
  if (kind === 'image') {
    if (mime === 'image/png' && head(8).join() === '137,80,78,71,13,10,26,10') return null;
    if (mime === 'image/jpeg' && b[0] === 0xff && b[1] === 0xd8) return null;
    if (mime === 'image/webp' && String.fromCharCode(...head(4)) === 'RIFF') return null;
    return 'Result bytes do not match the image type.';
  }
  if (kind === 'audio') {
    if (mime === 'audio/wav' && String.fromCharCode(...head(4)) === 'RIFF') return null;
    return 'Result bytes do not match the audio type.';
  }
  return 'Video validation is not implemented, so no video result is accepted.';
}

/* ---------- stateless entry points for the HUD (no DB yet: one request carries the whole approved payload) ---------- */
export function mediaCatalog() { return CAPABILITIES.map(({ id, kind, label, availability, unitUsd, unit, note, source }) => ({ id, kind, label, availability, unitUsd, unit, note, source })); }
export function mediaQuote(capabilityId: string, p: Params) {
  const r = propose(newStore(), 'quote', capabilityId, p);
  if (!r.ok) return r;
  return { ok: true as const, payloadHash: r.job.payloadHash, estimateUsd: Number.isNaN(r.job.estimateUsd) ? null : r.job.estimateUsd };
}
/** Runs one job end to end only when the caller sends the exact hash it was shown and a ceiling. Same request twice makes two jobs; real dedupe needs the DB step. */
export async function mediaRun(ownerId: string, capabilityId: string, p: Params, approvedHash: string, ceilingUsd: number) {
  const st = newStore(0);
  const pr = propose(st, ownerId, capabilityId, p); if (!pr.ok) return pr;
  const ap = approve(st, ownerId, pr.job.id, String(approvedHash), Number(ceilingUsd)); if (!ap.ok) return ap;
  const d = await dispatch(st, ownerId, pr.job.id); if (!d.ok) return d;
  const { id, state, estimateUsd, spentUsd, error, result, kind, capabilityId: cid } = d.job;
  return { ok: true as const, job: { id, state, kind, capabilityId: cid, estimateUsd: Number.isNaN(estimateUsd) ? null : estimateUsd, spentUsd, error, result } };
}
