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
  idleMinutes?: number;
  autoTitle?: boolean;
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
      { $set: { activeId: data.activeId ?? null, activeConvoId: data.activeConvoId ?? null, captureMode: data.captureMode ?? 'approval_required', opMode: data.opMode ?? 'automatic', idleMinutes: clampIdle(data.idleMinutes), autoTitle: data.autoTitle !== false, updatedAt: new Date().toISOString() } },
      { upsert: true },
    ),
  ]);
}

function clampIdle(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(240, Math.max(5, Math.round(n))) : 30;
}

function hasOperatorKeys(v: unknown, depth = 0): boolean {
  if (depth > 8 || v === null || typeof v !== 'object') return false;
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (k.startsWith('$') || k.includes('\0')) return true;
    if (hasOperatorKeys(val, depth + 1)) return true;
  }
  return false;
}

const isObj = (v: unknown): v is Doc => !!v && typeof v === 'object' && !Array.isArray(v);

/** Validates an imported bundle. Returns clean data or a reason it was refused. */
function validateImport(raw: unknown): { ok: true; data: Data; counts: Record<string, number> } | { ok: false; error: string } {
  if (!isObj(raw)) return { ok: false, error: 'Not a JARVIS export' };
  if (hasOperatorKeys(raw)) return { ok: false, error: 'Bundle contains forbidden keys' };
  const list = (v: unknown, max: number): Doc[] =>
    (Array.isArray(v) ? v : []).filter((d) => isObj(d) && typeof d.id === 'string' && d.id.length > 0 && d.id.length < 80).slice(0, max) as Doc[];
  const projects = list(raw.projects, 200).map((p) => ({ ...p, facts: list(p.facts, 2000) }));
  if (Array.isArray(raw.projects) && raw.projects.length > 0 && projects.length === 0) return { ok: false, error: 'No valid projects found' };
  const data: Data = {
    projects,
    activeId: typeof raw.activeId === 'string' ? raw.activeId : null,
    registry: list(raw.registry, 500),
    proposals: list(raw.proposals, 500),
    audit: list(raw.audit, 200),
    convos: list(raw.convos, 100).map((c) => ({ ...c, messages: (Array.isArray(c.messages) ? c.messages : []).filter(isObj).slice(-100) })),
    activeConvoId: typeof raw.activeConvoId === 'string' ? raw.activeConvoId : null,
    captureMode: ['automatic', 'approval_required', 'manual_only'].includes(String(raw.captureMode)) ? String(raw.captureMode) : 'approval_required',
    opMode: ['standard', 'deep_thinking', 'automatic'].includes(String(raw.opMode)) ? String(raw.opMode) : 'automatic',
    idleMinutes: clampIdle(raw.idleMinutes),
    autoTitle: raw.autoTitle !== false,
  };
  return {
    ok: true,
    data,
    counts: {
      projects: projects.length,
      memories: projects.reduce((n, p) => n + (p.facts as Doc[]).length, 0),
      conversations: data.convos?.length ?? 0,
      registry: data.registry?.length ?? 0,
    },
  };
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
    idleMinutes: clampIdle(settings.idleMinutes),
    autoTitle: settings.autoTitle !== false,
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
    const view = String(req.query?.view ?? '');
    if (req.method === 'GET' && view === 'export') {
      const { data } = await load(db);
      res.setHeader('Content-Disposition', 'attachment; filename="jarvis-export.json"');
      res.status(200).json({ app: 'jarvis-hud', schema: 1, exportedAt: new Date().toISOString(), ...(data ?? {}) });
      return;
    }
    if (req.method === 'GET' && view === 'health') {
      const t0 = Date.now();
      await db.command({ ping: 1 });
      const pingMs = Date.now() - t0;
      const names = ['projects', 'memories', 'conversations', 'proposals', 'audit', 'registry'];
      const counts: Record<string, number> = {};
      for (const n of names) counts[n] = await db.collection<any>(n).estimatedDocumentCount();
      const liveSessions = await db.collection<any>('sessions').countDocuments({ revoked: false });
      res.status(200).json({
        ok: true,
        db: { pingMs, counts },
        sessions: liveSessions,
        env: { groq: !!(process.env.GROQ_API_KEY ?? process.env.API_KEY), mongo: true, passcode: !!process.env.MEMORY_TOKEN },
        models: { standard: process.env.GROQ_STANDARD_MODEL ?? 'openai/gpt-oss-20b', deep: process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b', stt: process.env.GROQ_STT_MODEL ?? 'whisper-large-v3-turbo', tts: process.env.GROQ_TTS_MODEL ?? 'canopylabs/orpheus-v1-english' },
        at: new Date().toISOString(),
      });
      return;
    }
    if (req.method === 'GET') {
      res.status(200).json(await load(db));
      return;
    }
    if (req.method === 'POST' && view === 'import') {
      const bundle = req.body?.bundle;
      if (!bundle || JSON.stringify(bundle).length > 900_000) {
        res.status(400).json({ error: 'Bundle missing or too large' });
        return;
      }
      const v = validateImport(bundle);
      if (!v.ok) {
        res.status(400).json({ error: v.error });
        return;
      }
      if (req.body?.dryRun === true) {
        res.status(200).json({ ok: true, dryRun: true, counts: v.counts });
        return;
      }
      // Safety snapshot of what is there now, so an import can be reversed.
      const current = await load(db);
      const backups = db.collection<any>('backups');
      await backups.insertOne({ at: new Date().toISOString(), data: current.data });
      const old = await backups.find({}, { projection: { _id: 1 } }).sort({ at: -1 }).skip(3).toArray();
      if (old.length) await backups.deleteMany({ _id: { $in: old.map((d: any) => d._id) } });
      await save(db, v.data);
      res.status(200).json({ ok: true, counts: v.counts, backedUp: true });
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
