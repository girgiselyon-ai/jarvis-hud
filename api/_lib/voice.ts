/** OpenRouter voice (TTS). Free path: `:free` speech models join the server voice chain (Groq -> Gemini ->
 *  OpenRouter free). The free list is discovered live from the models API (output_modalities=speech), cached
 *  6 hours, with a static fallback grounded on 2026-12-02. Paid path: priced approval cards in paid-tools.ts.
 *  Docs: https://openrouter.ai/docs/guides/overview/multimodal/text-to-speech */
import { userSearchKey } from './web.js';

type Doc = Record<string, any>;

export const OR_FREE_TTS_FALLBACK = ['fish-audio/s3-pro:free', 'heygen/heygen-voice-1-turbo:free', 'fish-audio/s2.1-pro-free:free'];
const CACHE_MS = 6 * 60 * 60 * 1000;

/** The free TTS model ids, live-discovered when possible. */
export async function openrouterFreeTtsModels(db: any): Promise<string[]> {
  const c: Doc | null = await db.collection('web_conf').findOne({ _id: 'or-tts-free' });
  if (c?.at && Date.now() - new Date(String(c.at)).getTime() < CACHE_MS && Array.isArray(c.models) && c.models.length) return c.models.map(String);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/models?output_modalities=speech', { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) return OR_FREE_TTS_FALLBACK;
    const j: any = await r.json();
    const ids = (Array.isArray(j?.data) ? j.data : []).map((m: any) => String(m?.id ?? '')).filter((id: string) => id.endsWith(':free'));
    const models = ids.length ? ids : OR_FREE_TTS_FALLBACK;
    await db.collection('web_conf').updateOne({ _id: 'or-tts-free' }, { $set: { models, at: new Date().toISOString() } }, { upsert: true });
    return models;
  } catch {
    return OR_FREE_TTS_FALLBACK;
  }
}

export async function openrouterKey(db: any): Promise<string | 'off' | null> {
  const saved = await userSearchKey(db, 'openrouter');
  if (saved === 'off') return 'off';
  return saved ?? process.env.OPENROUTER_API_KEY ?? null;
}

/** heygen voices are a published enum, so a default is safe; fish models publish no voice list, so voice is omitted. */
const defaultVoice = (model: string): string | null => (model.startsWith('heygen/') ? 'nadine' : null);

/** Try the free OpenRouter TTS models in order. Returns the audio bytes and the model that answered. */
export async function openrouterFreeTts(db: any, text: string): Promise<{ ok: boolean; bytes?: Buffer; mime?: string; model?: string; error?: string }> {
  const key = await openrouterKey(db);
  if (key === 'off') return { ok: false, error: 'OpenRouter off in KEYS & LIMITS' };
  if (!key) return { ok: false, error: 'no OpenRouter key' };
  const notes: string[] = [];
  for (const model of await openrouterFreeTtsModels(db)) {
    try {
      const body: Doc = { model, input: text.slice(0, 900), response_format: 'mp3' };
      const v = defaultVoice(model);
      if (v) body.voice = v;
      const r = await fetch('https://openrouter.ai/api/v1/audio/speech', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) { notes.push(`${model}: HTTP ${r.status}`); continue; }
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length < 100) { notes.push(`${model}: no audio`); continue; }
      return { ok: true, bytes, mime: r.headers.get('content-type') ?? 'audio/mpeg', model };
    } catch {
      notes.push(`${model}: unreachable`);
    }
  }
  return { ok: false, error: notes.join('; ') || 'no free OpenRouter voice answered' };
}
