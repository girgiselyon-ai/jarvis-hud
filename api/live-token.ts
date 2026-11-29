/**
 * Mints a single-use ephemeral token for the Gemini Live API.
 * The long-lived key stays in the server environment; the browser only ever
 * sees a token that expires in minutes and can open one session.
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

  const expireTime = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(Date.now() + 60 * 1000).toISOString();

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1alpha/auth_tokens?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uses: 1, expireTime, newSessionExpireTime }),
      },
    );
    const data: any = await response.json();
    if (!response.ok) {
      res.status(response.status).json({ error: data?.error?.message ?? 'token mint failed' });
      return;
    }
    res.status(200).json({
      token: data.name,
      model: process.env.LIVE_MODEL ?? null,
      expireTime,
    });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'token mint failed' });
  }
}
