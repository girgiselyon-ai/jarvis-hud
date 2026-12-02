// Real image providers behind the media job layer. Every call here uses the owner's own key and is reached only from an approved job.
// fetch is injectable so tests never touch the network. Nothing here stores a key or logs one.
export type MediaErrKind = 'quota' | 'auth' | 'refused' | 'unavailable';
export class MediaError extends Error {
  constructor(public kind: MediaErrKind, message: string, public status = 0) { super(message); }
}
export interface Gen { mime: string; bytes: Uint8Array; costUsd: number; model: string; tokensIn?: number; tokensOut?: number }
type F = typeof fetch;
const TIMEOUT_MS = 55000;

export function sniffMime(b: Uint8Array): string {
  if (b.length > 8 && b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.length > 12 && String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}
const b64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64'));
const clip = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').slice(0, 140);
async function json(r: Response): Promise<any> { try { return await r.json(); } catch { return {}; } }
async function post(f: F, url: string, headers: Record<string, string>, body: unknown): Promise<Response> {
  try {
    return await f(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch { throw new MediaError('unavailable', 'The provider did not answer in time.'); }
}

/** Cloudflare Workers AI, FLUX.1 schnell. The saved secret is "ACCOUNT_ID:API_TOKEN". Free allocation: 10,000 neurons a day. */
export function parseCloudflareSecret(secret: string): { account: string; token: string } | null {
  const m = /^([a-f0-9]{32}):([A-Za-z0-9_-]{20,200})$/.exec(secret.trim());
  return m ? { account: m[1], token: m[2] } : null;
}
export async function runCloudflare(secret: string, prompt: string, f: F = fetch): Promise<Gen> {
  const c = parseCloudflareSecret(secret);
  if (!c) throw new MediaError('auth', 'The saved Cloudflare key is not in the form ACCOUNT_ID:API_TOKEN.');
  const r = await post(f, `https://api.cloudflare.com/client/v4/accounts/${c.account}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { Authorization: `Bearer ${c.token}` }, { prompt: prompt.slice(0, 2000), steps: 4 });
  const j = await json(r);
  if (!r.ok) {
    const e = Array.isArray(j.errors) ? j.errors[0] : null;
    const code = Number(e?.code ?? 0);
    if (code === 3036) throw new MediaError('quota', 'Cloudflare says the daily free allocation (10,000 neurons) is used up.', r.status);
    if (code === 3040) throw new MediaError('quota', 'Cloudflare says it is out of capacity right now.', r.status);
    if (r.status === 401 || r.status === 403) throw new MediaError('auth', `Cloudflare refused the key (${r.status}).`, r.status);
    if (r.status === 429) throw new MediaError('quota', 'Cloudflare is rate limiting this key.', r.status);
    throw new MediaError('refused', `Cloudflare answered ${r.status}${e?.message ? `: ${clip(e.message)}` : ''}.`, r.status);
  }
  const img = j?.result?.image ?? j?.image;
  if (typeof img !== 'string' || !img) throw new MediaError('refused', 'Cloudflare returned no image.');
  return { mime: 'image/jpeg', bytes: b64(img), costUsd: 0, model: 'flux-1-schnell' };
}

/** Hugging Face Inference (hf-inference). The official pricing page lists no free credits for free accounts, so an account with credits can be billed. */
export async function runHuggingFace(secret: string, prompt: string, f: F = fetch): Promise<Gen> {
  const r = await post(f, 'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell', { Authorization: `Bearer ${secret.trim()}`, Accept: 'image/png' }, { inputs: prompt.slice(0, 2000) });
  if (!r.ok) {
    const j = await json(r);
    if (r.status === 402) throw new MediaError('quota', 'Hugging Face says this account has no credits left for inference.', 402);
    if (r.status === 429) throw new MediaError('quota', 'Hugging Face is rate limiting this key.', 429);
    if (r.status === 401 || r.status === 403) throw new MediaError('auth', `Hugging Face refused the key (${r.status}).`, r.status);
    if (r.status === 503) throw new MediaError('unavailable', 'The Hugging Face model is loading or busy.', 503);
    throw new MediaError('refused', `Hugging Face answered ${r.status}${j?.error ? `: ${clip(typeof j.error === 'string' ? j.error : j.error?.message)}` : ''}.`, r.status);
  }
  const bytes = new Uint8Array(await r.arrayBuffer());
  return { mime: sniffMime(bytes), bytes, costUsd: 0, model: 'FLUX.1-schnell' };
}

/** OpenRouter Images API (openrouter.ai/docs/guides/overview/multimodal/image-generation). The chain step uses only
 *  models with a listed :free variant; a paid OpenRouter image model runs only from a priced approval card.
 *  The response carries the real usage.cost, which is recorded. */
export async function runOpenRouter(secret: string, prompt: string, f: F = fetch): Promise<Gen> {
  const auth = { Authorization: `Bearer ${secret.trim()}` };
  let models: any = {};
  try {
    const mr = await f('https://openrouter.ai/api/v1/images/models', { headers: auth, signal: AbortSignal.timeout(TIMEOUT_MS) });
    models = await json(mr);
    if (!mr.ok) {
      if (mr.status === 401 || mr.status === 403) throw new MediaError('auth', `OpenRouter refused the key (${mr.status}).`, mr.status);
      throw new MediaError('unavailable', `OpenRouter model list answered ${mr.status}.`, mr.status);
    }
  } catch (e) {
    if (e instanceof MediaError) throw e;
    throw new MediaError('unavailable', 'OpenRouter did not answer in time.');
  }
  const list: any[] = Array.isArray(models?.data) ? models.data : Array.isArray(models) ? models : [];
  const free = list.map((m) => String(m?.id ?? m?.slug ?? '')).find((id) => id.endsWith(':free'));
  if (!free) throw new MediaError('unavailable', 'OpenRouter lists no free image model right now.');
  const r = await post(f, 'https://openrouter.ai/api/v1/images', auth, { model: free, prompt: prompt.slice(0, 2000), n: 1 });
  const j = await json(r);
  if (!r.ok) {
    const msg = clip(j?.error?.message ?? j?.error ?? '');
    if (r.status === 401 || r.status === 403) throw new MediaError('auth', `OpenRouter refused the key (${r.status})${msg ? `: ${msg}` : ''}.`, r.status);
    if (r.status === 402) throw new MediaError('quota', `OpenRouter says the account cannot cover this request${msg ? `: ${msg}` : ''}.`, 402);
    if (r.status === 429) throw new MediaError('quota', 'OpenRouter is rate limiting this key.', 429);
    throw new MediaError('refused', `OpenRouter answered ${r.status}${msg ? `: ${msg}` : ''}.`, r.status);
  }
  const item = Array.isArray(j?.data) ? j.data[0] : null;
  let bytes: Uint8Array | null = null;
  if (typeof item?.b64_json === 'string' && item.b64_json) bytes = b64(item.b64_json);
  else if (typeof item?.url === 'string' && item.url) {
    try {
      const ir = await f(item.url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (ir.ok) bytes = new Uint8Array(await ir.arrayBuffer());
    } catch { bytes = null; }
  }
  if (!bytes || bytes.length === 0) throw new MediaError('refused', 'OpenRouter returned no image.');
  const cost = Number(j?.usage?.cost ?? 0);
  return { mime: sniffMime(bytes), bytes, costUsd: Number.isFinite(cost) ? cost : 0, model: free, tokensIn: Number(j?.usage?.prompt_tokens ?? 0) || undefined, tokensOut: Number(j?.usage?.completion_tokens ?? 0) || undefined };
}

/** Google Gemini image models. Paid: the model list says no free tier. Uses the owner's own Gemini key. */
export async function runGemini(secret: string, model: string, prompt: string, unitUsd: number, f: F = fetch): Promise<Gen> {
  const r = await post(f, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': secret.trim() },
    { contents: [{ parts: [{ text: prompt.slice(0, 2000) }] }], generationConfig: { responseModalities: ['IMAGE'] } });
  const j = await json(r);
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new MediaError('auth', `Google refused the key (${r.status}).`, r.status);
    if (r.status === 429) throw new MediaError('quota', 'Google says this key has no image quota right now.', 429);
    throw new MediaError('refused', `Google answered ${r.status}${j?.error?.message ? `: ${clip(j.error.message)}` : ''}.`, r.status);
  }
  const parts: any[] = j?.candidates?.[0]?.content?.parts ?? [];
  const p = parts.find((x) => x?.inlineData?.data || x?.inline_data?.data);
  const data = p?.inlineData?.data ?? p?.inline_data?.data;
  if (typeof data !== 'string') throw new MediaError('refused', 'Google returned no image (the prompt may have been declined). Nothing was charged.');
  return { mime: 'image/png', bytes: b64(data), costUsd: unitUsd, model };
}

/** OpenAI image models. Billed by tokens: the cost is worked out from the usage the API reports. */
export async function runOpenAI(secret: string, model: string, prompt: string, f: F = fetch): Promise<Gen> {
  const r = await post(f, 'https://api.openai.com/v1/images/generations', { Authorization: `Bearer ${secret.trim()}` }, { model, prompt: prompt.slice(0, 2000), size: '1024x1024', n: 1 });
  const j = await json(r);
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new MediaError('auth', `OpenAI refused the key (${r.status}).`, r.status);
    if (r.status === 429) throw new MediaError('quota', 'OpenAI says this key is out of quota or rate limited.', 429);
    throw new MediaError('refused', `OpenAI answered ${r.status}${j?.error?.message ? `: ${clip(j.error.message)}` : ''}.`, r.status);
  }
  const d = j?.data?.[0]?.b64_json;
  if (typeof d !== 'string') throw new MediaError('refused', 'OpenAI returned no image.');
  const u = j?.usage ?? {};
  const cost = +(((Number(u.input_tokens) || 0) * 5 + (Number(u.output_tokens) || 0) * 30) / 1e6).toFixed(4);
  return { mime: 'image/png', bytes: b64(d), costUsd: cost, model, tokensIn: Number(u.input_tokens) || 0, tokensOut: Number(u.output_tokens) || 0 };
}

/** Pollinations Classic API: free, no key, no account. Limits: per IP address (shared by this server), one request per 45 seconds, 768 px at most, a small logo on every image, and results are cached publicly by URL, so the prompt is part of a public link. */
export async function runPollinations(prompt: string, f: F = fetch): Promise<Gen> {
  const text = prompt.trim().slice(0, 600);
  let r: Response;
  try { r = await f(`https://image.pollinations.ai/prompt/${encodeURIComponent(text)}?width=768&height=768&seed=${Math.floor(Math.random() * 1e6)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new MediaError('unavailable', 'Pollinations did not answer in time.'); }
  if (r.status === 402 || r.status === 429) throw new MediaError('quota', 'Pollinations asks for a pause (one free image every 45 seconds per IP).', r.status);
  if (!r.ok) throw new MediaError('refused', `Pollinations answered ${r.status}.`, r.status);
  const bytes = new Uint8Array(await r.arrayBuffer());
  return { mime: sniffMime(bytes), bytes, costUsd: 0, model: 'pollinations' };
}
