import { SYSTEM_INSTRUCTION, TEXT_MODEL, functionDeclarations } from '../src/lib/tools';

/**
 * Text-console proxy: the browser sends the turn history, the server calls
 * Gemini with the J.A.R.V.I.S. instruction and tool declarations, and returns
 * plain text plus any function calls for the HUD to execute locally.
 */
export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  const key = process.env.API_KEY;
  if (!key) {
    res.status(503).json({ error: 'API key not configured on the server' });
    return;
  }

  const contents = req.body?.contents;
  if (!Array.isArray(contents) || contents.length === 0) {
    res.status(400).json({ error: 'contents[] required' });
    return;
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
          tools: [{ functionDeclarations }],
        }),
      },
    );
    const data: any = await response.json();
    if (!response.ok) {
      res.status(response.status).json({ error: data?.error?.message ?? 'generate failed' });
      return;
    }

    const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    const functionCalls = parts
      .filter((part) => part.functionCall)
      .map((part) => ({
        id: part.functionCall.id ?? '',
        name: part.functionCall.name ?? '',
        args: part.functionCall.args ?? {},
      }));

    res.status(200).json({ text, functionCalls });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'generate failed' });
  }
}
