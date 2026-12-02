// Step 4/5 code (local, UNCONNECTED): a provider-neutral job layer for image, audio and video generation.
// Nothing here calls a real provider, uses a key, or spends money. Only the MOCK provider can run. Real providers are listed as
// NEEDS_CONNECTION descriptors with the official prices we read, so the numbers can be approved before anything is wired.
// Rules enforced in code: exact-payload approval with a cost ceiling, budget reserve before dispatch, one job id = one generation
// (retry returns the same job, never a second charge), byte validation, honest states, owner scoping.
import { createHash, randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export type MediaKind = 'image' | 'audio' | 'video';
export type JobState = 'PROPOSED' | 'WAITING_APPROVAL' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN';
export type Availability = 'AVAILABLE' | 'NEEDS_CONNECTION' | 'NEEDS_PAID_ACCESS' | 'PLANNED' | 'DISABLED' | 'UNAVAILABLE';

export interface Capability {
  id: string; kind: MediaKind; label: string; provider: string; model: string; availability: Availability;
  mock: boolean; /** USD per unit for the ceiling check; null when the official page gives no fixed number */
  unitUsd: number | null; unit: string; source: string; note?: string;
}
/** Prices read from the official pages on 2026-11-30. NEEDS_PAID_ACCESS means the provider lists no free tier for it. */
export const CAPABILITIES: Capability[] = [
  { id: 'mock-image', kind: 'image', label: 'Mock image (local test pattern)', provider: 'local', model: 'mock-1', availability: 'AVAILABLE', mock: true, unitUsd: 0, unit: 'image', source: 'local', note: 'A generated test pattern, not an AI image.' },
  { id: 'gemini-3.1-flash-lite-image', kind: 'image', label: 'Gemini 3.1 Flash Lite Image', provider: 'google', model: 'gemini-3.1-flash-lite-image', availability: 'NEEDS_PAID_ACCESS', mock: false, unitUsd: 0.0336, unit: '1K image', source: 'https://ai.google.dev/gemini-api/docs/pricing', note: 'No free tier. Needs a Gemini API key with billing.' },
  { id: 'gemini-nano-banana-2.1', kind: 'image', label: 'Gemini Nano Banana 2.1', provider: 'google', model: 'gemini-nano-banana-2.1', availability: 'NEEDS_PAID_ACCESS', mock: false, unitUsd: 0.0336, unit: '1K image', source: 'https://ai.google.dev/gemini-api/docs/pricing', note: '2K is $0.0504 and 4K is $0.113.' },
  { id: 'openai-gpt-image-1-mini', kind: 'image', label: 'OpenAI gpt-image-1-mini', provider: 'openai', model: 'gpt-image-1-mini', availability: 'NEEDS_CONNECTION', mock: false, unitUsd: null, unit: 'image', source: 'https://developers.openai.com/api/docs/pricing', note: 'Priced per token ($2.50 in / $8 out per 1M), no fixed price per image on the page.' },
  { id: 'free-image', kind: 'image', label: 'Free image (Cloudflare first, then your chosen options)', provider: 'free', model: 'flux-1-schnell', availability: 'NEEDS_CONNECTION', mock: false, unitUsd: 0, unit: 'image', source: 'https://developers.cloudflare.com/workers-ai/platform/pricing/', note: 'Cloudflare gives 10,000 free neurons a day. When it says the daily quota is used, the options you switched on are tried next: Pollinations (free, public prompts, logo) and Hugging Face (lists no free credits for free accounts, can bill an account that has credits).' },
  { id: 'openai-gpt-image-2.6-flare', kind: 'image', label: 'OpenAI GPT-Image-2.6 Flare', provider: 'openai', model: 'gpt-image-2.6-flare', availability: 'NEEDS_CONNECTION', mock: false, unitUsd: null, unit: 'image', source: 'https://platform.openai.com/docs/pricing', note: 'OpenAI bills by tokens and the official page gives no fixed price per image. The real tokens and cost are shown after it runs.' },
  { id: 'mock-audio', kind: 'audio', label: 'Mock audio (local tone)', provider: 'local', model: 'mock-1', availability: 'AVAILABLE', mock: true, unitUsd: 0, unit: 'second', source: 'local' },
  { id: 'mock-video', kind: 'video', label: 'Mock video (not generated)', provider: 'local', model: 'mock-1', availability: 'AVAILABLE', mock: true, unitUsd: 0, unit: 'second', source: 'local', note: 'Asynchronous job flow only. Produces no real video.' },
  { id: 'real-video', kind: 'video', label: 'Video provider', provider: 'none', model: '-', availability: 'PLANNED', mock: false, unitUsd: null, unit: 'second', source: 'https://ai.google.dev/gemini-api/docs/video', note: 'Google reports the Veo 3.1 Preview shutdown. No provider chosen. Not offered.' },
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
  if (Number.isNaN(j.estimateUsd)) { if (!cap(j.capabilityId)?.mock) return fail('No fixed price is known for this request, so it cannot be approved.'); }
  else if (j.estimateUsd > ceilingUsd) return fail(`The estimate ($${j.estimateUsd}) is above the ceiling you approved ($${ceilingUsd}).`);
  j.approved = true; j.ceilingUsd = ceilingUsd;
  return { ok: true, job: j };
}

export interface Provider { run(job: Job): Promise<{ providerJobId: string; mime: string; bytes: Uint8Array; costUsd: number }> }
const REAL_PROVIDERS: Record<string, Provider | undefined> = {}; // intentionally empty: no real provider is wired

/** Step 3: dispatch. Reserves budget first, never runs an unapproved or unconnected job, and is idempotent per job id. */
export async function dispatch(store: Store, ownerId: string, jobId: string, mock = true): Promise<{ ok: true; job: Job } | Err> {
  const j = store.jobs.get(jobId);
  if (!j || j.ownerId !== ownerId) return fail('Job not found.');
  if (j.state === 'SUCCEEDED' || j.state === 'RUNNING') return { ok: true, job: j }; // retry returns the same job, no second generation
  if (j.state !== 'WAITING_APPROVAL' || !j.approved || j.ceilingUsd === null) return fail('Not approved.');
  const c = cap(j.capabilityId)!;
  const provider = c.mock ? mockProvider(c) : REAL_PROVIDERS[c.provider];
  if (!provider || (!c.mock && c.availability !== 'AVAILABLE')) { j.state = 'FAILED'; j.error = `${c.label} is not connected. Nothing was sent and nothing was charged.`; return { ok: true, job: j }; }
  if (!c.mock) {
    const used = store.reserved.get(ownerId) ?? 0;
    if (used + j.estimateUsd > store.dailyCapUsd) { j.state = 'FAILED'; j.error = 'The daily budget would be exceeded. Nothing was sent.'; return { ok: true, job: j }; }
    store.reserved.set(ownerId, used + j.estimateUsd);
  }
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
  void mock;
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

/* ---------- mock provider: deterministic local bytes, no network ---------- */
function crc32(buf: Uint8Array) { let c, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type: string, data: Uint8Array) { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); Buffer.from(data).copy(out, 8); out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), Buffer.from(data)])), 8 + data.length); return out; }
export function mockPng(w: number, h: number, seed: string): Uint8Array {
  const s = parseInt(sha(seed).slice(0, 6), 16); const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = ((s >> 16) + x) & 255; raw[o + 1] = ((s >> 8) + y) & 255; raw[o + 2] = (s + ((x ^ y) >> 1)) & 255; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]));
}
function mockWav(seconds: number): Uint8Array {
  const rate = 8000, n = Math.min(seconds, 5) * rate, d = Buffer.alloc(44 + n * 2);
  d.write('RIFF', 0); d.writeUInt32LE(36 + n * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22); d.writeUInt32LE(rate, 24); d.writeUInt32LE(rate * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) d.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  return new Uint8Array(d);
}
function mockProvider(c: Capability): Provider {
  return { async run(j) {
    if (c.kind === 'image') return { providerJobId: `mock-${j.id.slice(0, 8)}`, mime: 'image/png', bytes: mockPng(Math.min(j.params.width ?? 256, 256), Math.min(j.params.height ?? 256, 256), j.payloadHash), costUsd: 0 };
    if (c.kind === 'audio') return { providerJobId: `mock-${j.id.slice(0, 8)}`, mime: 'audio/wav', bytes: mockWav(j.params.seconds ?? 1), costUsd: 0 };
    return { providerJobId: `mock-${j.id.slice(0, 8)}`, mime: 'video/mp4', bytes: new Uint8Array([0]), costUsd: 0 }; // rejected by validateBytes on purpose: no fake video
  } };
}

/* ---------- stateless entry points for the HUD (no DB yet: one request carries the whole approved payload) ---------- */
export function mediaCatalog() { return CAPABILITIES.map(({ id, kind, label, availability, mock, unitUsd, unit, note, source }) => ({ id, kind, label, availability, mock, unitUsd, unit, note, source })); }
export function mediaQuote(capabilityId: string, p: Params) {
  const r = propose(newStore(), 'quote', capabilityId, p);
  if (!r.ok) return r;
  return { ok: true as const, payloadHash: r.job.payloadHash, estimateUsd: Number.isNaN(r.job.estimateUsd) ? null : r.job.estimateUsd, mock: !!cap(capabilityId)?.mock };
}
/** Runs one job end to end only when the caller sends the exact hash it was shown and a ceiling. Same request twice makes two mock jobs; real dedupe needs the DB step. */
export async function mediaRun(ownerId: string, capabilityId: string, p: Params, approvedHash: string, ceilingUsd: number) {
  const st = newStore(0);
  const pr = propose(st, ownerId, capabilityId, p); if (!pr.ok) return pr;
  const ap = approve(st, ownerId, pr.job.id, String(approvedHash), Number(ceilingUsd)); if (!ap.ok) return ap;
  const d = await dispatch(st, ownerId, pr.job.id); if (!d.ok) return d;
  const { id, state, estimateUsd, spentUsd, error, result, kind, capabilityId: cid } = d.job;
  return { ok: true as const, job: { id, state, kind, capabilityId: cid, estimateUsd: Number.isNaN(estimateUsd) ? null : estimateUsd, spentUsd, error, result, mock: !!cap(cid)?.mock } };
}
