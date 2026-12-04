import { MongoClient, type Db } from 'mongodb';

import { providerOf, limitHeaders, observe } from './limits.js';
import { resolveDataEnv } from './env.js';

let client: MongoClient | null = null;

// Observe provider responses (status and rate-limit headers only) for the limits panel. Never touches request data or keys.
const realFetch = globalThis.fetch;
if (!(globalThis as any).__jarvisLimits) {
  (globalThis as any).__jarvisLimits = true;
  globalThis.fetch = (async (input: any, init?: any) => {
    const res = await realFetch(input, init);
    try {
      const p = providerOf(typeof input === 'string' ? input : String(input?.url ?? input));
      if (p && client) await Promise.race([observe(client.db(resolveDataEnv().dbName), p, res.status, limitHeaders(res.headers)), new Promise((r) => setTimeout(r, 1500))]);
    } catch { /* tracking must never break a call */ }
    return res;
  }) as typeof fetch;
}

export async function getDb(): Promise<Db | null> {
  // Test seam: only active when a test sets both switches in its own process. Production never sets them.
  if (process.env.JARVIS_TEST_DB === '1' && (globalThis as any).__jarvisTestDb) return (globalThis as any).__jarvisTestDb as Db;
  const raw = process.env.MONGODB_URI ?? '';
  const m = raw.match(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/);
  const uri = m ? m[0] : raw.trim();
  if (!uri) return null;
  if (!client) client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
  await client.connect();
  // The database name comes from the declared stage: a preview or a local run never touches the production data.
  return client.db(resolveDataEnv().dbName);
}

export async function resetDb(): Promise<void> {
  try {
    await client?.close();
  } catch {
    /* ignore */
  }
  client = null;
}
