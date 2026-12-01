import { requireSession } from './_lib/session.js';
import { geminiModels, geminiServerKey } from './_lib/brain.js';
/**
 * Speech to text on Groq Whisper. The browser posts a short recorded clip as
 * base64; the key never leaves the server.
 */
const GROQ_STT_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const STT_MODEL = process.env.GROQ_STT_MODEL ?? 'whisper-large-v3-turbo';

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  if (!(await requireSession(req, res))) return;
  const key = process.env.GROQ_API_KEY ?? process.env.API_KEY;
  const geminiKey = await geminiServerKey();
  if (!key && !geminiKey) {
    res.status(503).json({ error: 'API key not configured on the server' });
    return;
  }

  const audio = req.body?.audio;
  if (typeof audio !== 'string' || audio.length === 0) {
    res.status(400).json({ error: 'audio (base64) required' });
    return;
  }

  // Gemini audio understanding first, model by model in the brain's order; Whisper after all of them.
  if (geminiKey) {
    const mimeType: string = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    for (const gm of geminiModels().slice(0, 4)) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'Transcribe the audio exactly as spoken, in the language it is spoken in (Egyptian Arabic in Arabic letters, English in English, mixed speech stays mixed). Never translate. Output only the transcript, no commentary, no timestamps.' }, { inline_data: { mime_type: mimeType, data: audio } }] }], generationConfig: { temperature: 0 } }),
          signal: AbortSignal.timeout(20_000),
        });
        const j: any = await r.json().catch(() => ({}));
        const text = r.ok ? (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => String(p.text ?? '')).join('').trim() : '';
        if (text) {
          res.status(200).json({ text, engine: 'gemini', model: gm });
          return;
        }
      } catch { /* next model */ }
    }
  }

  try {
    const bytes = Buffer.from(audio, 'base64');
    const mimeType: string = req.body?.mimeType ?? 'audio/webm';
    const extension = mimeType.includes('wav') ? 'wav' : mimeType.includes('mp4') ? 'm4a' : 'webm';
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mimeType }), `clip.${extension}`);
    form.append('model', STT_MODEL);
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const language = req.body?.language;
    if (typeof language === 'string' && language.length > 0) form.append('language', language);

    const response = await fetch(GROQ_STT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    const data: any = await response.json();
    if (!response.ok) {
      res.status(response.status).json({ error: data?.error?.message ?? 'transcription failed' });
      return;
    }
    res.status(200).json({ text: String(data?.text ?? '').trim() });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'transcription failed' });
  }
}
