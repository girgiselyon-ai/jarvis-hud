import { requireSession } from './_lib/session.js';
import { geminiServerKey } from './_lib/brain.js';
import { openrouterFreeTts } from './_lib/voice.js';
/**
 * Speech out of text. Latin text: Groq Orpheus first (fast, proven), Gemini after it. Arabic: Gemini only
 * (Orpheus is English-only), with the reason returned so the browser voice can take over. Returns audio bytes so the
 * HUD can play them through the same analyser that drives the Arc Core.
 */
const GROQ_TTS_URL = 'https://api.groq.com/openai/v1/audio/speech';
const TTS_MODEL = process.env.GROQ_TTS_MODEL ?? 'canopylabs/orpheus-v1-english';
const TTS_VOICE = process.env.GROQ_TTS_VOICE ?? 'troy';

/** Wraps raw 16-bit mono PCM in a WAV header so the browser can decode it. */
function pcmToWav(pcm: Buffer, rate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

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
  const text = req.body?.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    res.status(400).json({ error: 'text required' });
    return;
  }
  const why: string[] = [];

  const tryGemini = async (): Promise<boolean> => {
    if (!geminiKey) { why.push('no Gemini key reachable'); return false; }
    const envModels = (process.env.GEMINI_TTS_MODELS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const models = envModels.length ? envModels : [process.env.GEMINI_TTS_MODEL ?? 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'];
    const voice = process.env.GEMINI_TTS_VOICE ?? 'Charon';
    for (const tm of models) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${tm}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': geminiKey },
          body: JSON.stringify({ contents: [{ parts: [{ text: text.slice(0, 900) }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }),
          signal: AbortSignal.timeout(9_000),
        });
        const j: any = await r.json().catch(() => ({}));
        const data: unknown = j.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ?? j.candidates?.[0]?.content?.parts?.[0]?.inline_data?.data;
        if (r.ok && typeof data === 'string' && data.length > 100) {
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Voice-Engine', 'gemini');
          res.setHeader('X-Voice-Model', tm);
          res.status(200).send(pcmToWav(Buffer.from(data, 'base64'), 24_000));
          return true;
        }
        why.push(`${tm}: HTTP ${r.status}${j?.error?.message ? ' ' + String(j.error.message).slice(0, 80) : ' no audio'}`);
      } catch (e) { why.push(`${tm}: ${e instanceof Error ? e.message.slice(0, 60) : 'error'}`); }
    }
    return false;
  };

  const tryOrpheus = async (): Promise<boolean> => {
    if (!key) { why.push('no Groq key'); return false; }
    try {
      const response = await fetch(GROQ_TTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: typeof req.body?.model === 'string' ? req.body.model : TTS_MODEL,
          voice: typeof req.body?.voice === 'string' ? req.body.voice : TTS_VOICE,
          input: text.slice(0, 900),
          response_format: 'wav',
        }),
        signal: AbortSignal.timeout(9_000),
      });
      if (!response.ok) { why.push(`orpheus: HTTP ${response.status} ${(await response.text()).slice(0, 80)}`); return false; }
      const buffer = Buffer.from(await response.arrayBuffer());
      res.setHeader('Content-Type', response.headers.get('content-type') ?? 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Voice-Engine', 'orpheus-english-only');
      res.status(200).send(buffer);
      return true;
    } catch (e) { why.push(`orpheus: ${e instanceof Error ? e.message.slice(0, 60) : 'error'}`); return false; }
  };

  // Free OpenRouter TTS models (:free variants, discovered live from the speech catalog). Paid OpenRouter
  // voices never run here: they go through a priced approval card (paid-tools.ts), never silently.
  const tryOpenRouter = async (): Promise<boolean> => {
    let db: any = null;
    try { const { getDb } = await import('./_lib/db.js'); db = await getDb(); } catch { db = null; }
    if (!db) { why.push('openrouter: no db'); return false; }
    const r = await openrouterFreeTts(db, text);
    if (!r.ok || !r.bytes) { why.push(`openrouter: ${(r.error ?? 'unavailable').slice(0, 100)}`); return false; }
    res.setHeader('Content-Type', r.mime ?? 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Voice-Engine', 'openrouter-free');
    res.setHeader('X-Voice-Model', r.model ?? '');
    res.status(200).send(r.bytes);
    return true;
  };

  const arabic = /[\u0600-\u06FF]/.test(text);
  // Latin text: the proven fast Orpheus voice first, Gemini second, free OpenRouter voices third. Arabic: Gemini,
  // then the multilingual free OpenRouter voices (Orpheus would voice just the Latin words).
  if (!arabic) {
    if (await tryOrpheus()) return;
    if (await tryGemini()) return;
    if (await tryOpenRouter()) return;
  } else if (await tryGemini()) {
    return;
  } else if (await tryOpenRouter()) return;
  const reason = why.join(' | ').slice(0, 300) || 'no engine';
  res.setHeader('X-Voice-Why', encodeURIComponent(reason));
  // Every free engine failed: offer the paid OpenRouter voice as a priced approval card (never runs silently).
  // Deduped by exact text and capped at 3 waiting cards so a failing chain cannot flood WAITING FOR YOU.
  let paidCard = false;
  try {
    const { getDb } = await import('./_lib/db.js');
    const db = await getDb();
    if (db) {
      const { openrouterKey } = await import('./_lib/voice.js');
      const key = await openrouterKey(db);
      if (key && key !== 'off') {
        const waiting = await db.collection('paid_jobs').countDocuments({ state: 'WAITING_APPROVAL' });
        if (waiting < 3) {
          const { proposePaidTool } = await import('./_lib/paid-tools.js');
          const r = await proposePaidTool(db, 'openrouter_tts', text);
          paidCard = r.ok === true;
        }
      }
    }
  } catch { /* the 503 below stays honest either way */ }
  res.status(503).json({ error: `${arabic ? 'Arabic voice' : 'Server voice'} unavailable: ${reason}`, paidCard, paidNote: paidCard ? 'A priced card for the paid OpenRouter voice is waiting in WAITING FOR YOU; it only runs if approved.' : undefined });
}
