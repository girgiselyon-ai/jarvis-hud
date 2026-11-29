export default async function handler(_req: any, res: any) {
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` } });
  const j: any = await r.json().catch(() => ({}));
  res.status(r.status).json({ ids: (j.data || []).map((m: any) => m.id), error: j.error?.message });
}
