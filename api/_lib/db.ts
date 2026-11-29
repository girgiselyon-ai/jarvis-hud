import { MongoClient, type Db } from 'mongodb';

let client: MongoClient | null = null;

export async function getDb(): Promise<Db | null> {
  const raw = process.env.MONGODB_URI ?? '';
  const m = raw.match(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/);
  const uri = m ? m[0] : raw.trim();
  if (!uri) return null;
  if (!client) client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  return client.db('jarvis');
}

export async function resetDb(): Promise<void> {
  try {
    await client?.close();
  } catch {
    /* ignore */
  }
  client = null;
}
