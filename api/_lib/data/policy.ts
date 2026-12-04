/** The policy records, read through the one registry and checked against the written contract.
 *  Tolerant on purpose: a row that fails its contract is still returned as it is and the problem is written to
 *  the audit, because a malformed settings row must never stop the app from answering. */
import { collection } from './collections.js';
import { parseNetPolicy } from './contracts.js';

type Doc = Record<string, any>;

// One warning per (row, problem) per instance: a hot read path must not fill the audit with the same line.
const warned = new Set<string>();

async function readOne(db: any, id: string): Promise<Doc | null> {
  const c = collection(db, 'net_policy');
  const doc = (await c.raw.findOne({ _id: id })) as Doc | null;
  if (!doc) return null;
  const parsed = parseNetPolicy(doc);
  if (!parsed.ok) {
    const sig = `${id}:${parsed.errors.join('|')}`;
    if (warned.has(sig) || warned.size > 50) return doc;
    warned.add(sig);
    try {
      await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'policy_contract', target: id, detail: parsed.errors.join('; ').slice(0, 160) });
    } catch {
      /* the audit must never break a read */
    }
  }
  return doc;
}

export const readGlobalPolicy = (db: any): Promise<Doc | null> => readOne(db, 'global');

export const readProviderPolicy = (db: any, provider: string): Promise<Doc | null> => readOne(db, provider);

/** Global and provider policy in one round trip, the way the gateway and the panel both need them. */
export async function readPolicies(db: any, provider: string): Promise<{ global: Doc | null; policy: Doc | null }> {
  const [global, policy] = await Promise.all([readGlobalPolicy(db), readProviderPolicy(db, provider)]);
  return { global, policy };
}
