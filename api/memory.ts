import type { Db } from 'mongodb';
import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';

type Doc = Record<string, any>;
interface Data {
  projects?: Doc[];
  activeId?: string | null;
  registry?: Doc[];
  proposals?: Doc[];
  audit?: Doc[];
  convos?: Doc[];
  activeConvoId?: string | null;
  captureMode?: string;
  opMode?: string;
}

async function replaceAll(db: Db, name: string, docs: Doc[]): Promise<void> {
  const col = db.collection<any>(name);
  const ids = docs.map((d) => String(d.id));
  if (docs.length > 0) {
    await col.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: String(d.id) }, replacement: { ...d, _id: String(d.id) }, upsert: true } })),
      { ordered: false },
    );
  }
  await col.deleteMany({ _id: { $nin: ids } });
}

async function save(db: Db, data: Data): Promise<void> {
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const memories: Doc[] = [];
  const projectDocs = projects.map((p) => {
    for (const f of p.facts ?? []) memories.push({ ...f, projectId: p.id });
    const { facts: _facts, ...rest } = p;
    return rest;
  });
  await Promise.all([
    replaceAll(db, 'projects', projectDocs),
    replaceAll(db, 'memories', memories),
    replaceAll(db, 'conversations', Array.isArray(data.convos) ? data.convos : []),
    replaceAll(db, 'proposals', Array.isArray(data.proposals) ? data.proposals : []),
    replaceAll(db, 'audit', Array.isArray(data.audit) ? data.audit : []),
    replaceAll(db, 'registry', Array.isArray(data.registry) ? data.registry : []),
    db.collection<any>('settings').updateOne(
      { _id: 'main' as any },
      { $set: { activeId: data.activeId ?? null, activeConvoId: data.activeConvoId ?? null, captureMode: data.captureMode ?? 'approval_required', opMode: data.opMode ?? 'automatic', updatedAt: new Date().toISOString() } },
      { upsert: true },
    ),
  ]);
}

const strip = ({ _id, ...rest }: Doc): Doc => rest;
const byOrder = (a: Doc, b: Doc, k: string): number => String(b[k] ?? '').localeCompare(String(a[k] ?? ''));

async function load(db: Db): Promise<{ data: Data | null; updatedAt: string | null }> {
  const settings = await db.collection<any>('settings').findOne({ _id: 'main' as any });
  if (!settings) {
    // One-time migration from the old single-document store.
    const legacy = await db.collection<any>('state').findOne({ _id: 'main' as any });
    if (legacy?.data) {
      await save(db, legacy.data as Data);
      return { data: legacy.data as Data, updatedAt: legacy.updatedAt ?? null };
    }
    return { data: null, updatedAt: null };
  }
  const [projects, memories, convos, proposals, audit, registry] = await Promise.all(
    ['projects', 'memories', 'conversations', 'proposals', 'audit', 'registry'].map((n) => db.collection<any>(n).find({}).toArray()),
  );
  const factsBy = new Map<string, Doc[]>();
  for (const m of memories.sort((a, b) => byOrder(b, a, 'at'))) {
    const list = factsBy.get(m.projectId) ?? [];
    const { projectId: _pid, ...fact } = strip(m);
    list.push(fact);
    factsBy.set(m.projectId, list);
  }
  const data: Data = {
    projects: projects.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).map((p) => ({ ...strip(p), facts: factsBy.get(p.id) ?? [] })),
    activeId: settings.activeId ?? null,
    registry: registry.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))).map(strip),
    proposals: proposals.sort((a, b) => byOrder(a, b, 'at')).map(strip),
    audit: audit.sort((a, b) => byOrder(a, b, 'at')).map(strip),
    convos: convos.sort((a, b) => byOrder(a, b, 'updatedAt')).map(strip),
    activeConvoId: settings.activeConvoId ?? null,
    captureMode: settings.captureMode ?? 'approval_required',
    opMode: settings.opMode ?? 'automatic',
  };
  return { data, updatedAt: settings.updatedAt ?? null };
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireSession(req, res))) return;
  try {
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'Memory store not configured on the server' });
      return;
    }
    if (req.method === 'GET') {
      res.status(200).json(await load(db));
      return;
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const data = req.body?.data;
      if (!data || typeof data !== 'object' || JSON.stringify(data).length > 900_000) {
        res.status(400).json({ error: 'Invalid payload' });
        return;
      }
      await save(db, data as Data);
      res.status(200).json({ ok: true, updatedAt: new Date().toISOString() });
      return;
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (e: any) {
    await resetDb();
    res.status(502).json({ error: 'Memory store unreachable', detail: String(e?.message ?? e).slice(0, 120) });
  }
}
