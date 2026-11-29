import { MongoClient } from 'mongodb';

let client: MongoClient | null = null;
async function col() {
  const raw = process.env.MONGODB_URI ?? '';
  const m = raw.match(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/);
  const uri = m ? m[0] : raw.trim();
  if (!uri) return null;
  if (!client) client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  return client.db('jarvis').collection<{ _id: string; data: unknown; updatedAt: string }>('state');
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.MEMORY_TOKEN;
  if (!key) return res.status(503).json({ error: 'Memory passcode not configured on the server' });
  if (req.headers['x-jarvis-key'] !== key) return res.status(401).json({ error: 'Passcode required' });
  try {
    const c = await col();
    if (!c) return res.status(503).json({ error: 'Memory store not configured on the server' });
    if (req.method === 'GET') {
      const doc = await c.findOne({ _id: 'main' });
      return res.status(200).json({ data: doc?.data ?? null, updatedAt: doc?.updatedAt ?? null });
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const data = req.body?.data;
      if (!data || typeof data !== 'object' || JSON.stringify(data).length > 900_000) {
        return res.status(400).json({ error: 'Invalid payload' });
      }
      const updatedAt = new Date().toISOString();
      await c.updateOne({ _id: 'main' }, { $set: { data, updatedAt } }, { upsert: true });
      return res.status(200).json({ ok: true, updatedAt });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e: any) {
    try { await client?.close(); } catch { /* ignore */ }
    client = null;
    return res.status(502).json({ error: 'Memory store unreachable', detail: String(e?.message ?? e).slice(0, 120), len: (process.env.MONGODB_URI ?? '').length, hasScheme: /mongodb(\+srv)?:\/\//.test(process.env.MONGODB_URI ?? '') });
  }
}
