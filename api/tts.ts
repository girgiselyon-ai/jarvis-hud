/**
 * Speech out of text on Groq (Orpheus). Returns audio bytes so the HUD can
 * play them through the same analyser that drives the Arc Core.
 */
const GROQ_TTS_URL = 'https://api.groq.com/openai/v1/audio/speech';
const TTS_MODEL = process.env.GROQ_TTS_MODEL ?? 'canopylabs/orpheus-v1-english';
const TTS_VOICE = process.env.GROQ_TTS_VOICE ?? 'troy';

export default async function handler(req: any, res: any): Promise<void> {
  const gate = process.env.MEMORY_TOKEN;
  if (!gate || req.headers['x-jarvis-key'] !== gate) {
    res.status(401).json({ error: 'Passcode required' });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  const key = process.env.GROQ_API_KEY ?? process.env.API_KEY;
  if (!key) {
    res.status(503).json({ error: 'API key not configured on the server' });
    return;
  }

  const text = req.body?.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    res.status(400).json({ error: 'text required' });
    return;
  }

  try {
    const response = await fetch(GROQ_TTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: typeof req.body?.model === 'string' ? req.body.model : TTS_MODEL,
        voice: typeof req.body?.voice === 'string' ? req.body.voice : TTS_VOICE,
        input: text.slice(0, 900),
        response_format: 'wav',
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      res.status(response.status).json({ error: detail.slice(0, 400) || 'speech failed' });
      return;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    res.setHeader('Content-Type', response.headers.get('content-type') ?? 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(buffer);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'speech failed' });
  }
}
