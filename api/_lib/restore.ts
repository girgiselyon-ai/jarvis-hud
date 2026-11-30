import crypto from 'node:crypto';
import { brainAudit } from './brain.js';
import { canon } from './companion.js';
import { driveInline, driveLs } from './drive.js';

type Doc = Record<string, any>;

/** Backup part -> { key inside the file -> collection it restores into }. Credentials, device and Drive tokens are never in backups and never restored. */
const PARTS: Record<string, Record<string, string>> = {
  settings: { settings: 'settings', policy: 'net_policy', web: 'web_conf', mcp: 'mcp_servers' },
  memory: { projects: 'projects', memories: 'memories' },
  library: { registry: 'registry', net_registry: 'net_registry', agents: 'agents_md' },
  routines: { routines: 'routines' },
};
const FILE_RE = /^backup-(\d{12})-(settings|memory|library|routines)\.json$/;
const PENDING_MINUTES = 15;
const SECRETISH = new Set(['apiKey', 'key', 'secret', 'token', 'ct', 'iv', 'tag', 'refreshToken', 'accessToken', 'password']);

export const cleanDoc = (d: Doc): Doc => {
  const out: Doc = {};
  for (const [k, v] of Object.entries(d ?? {})) if (!SECRETISH.has(k)) out[k] = v;
  return out;
};
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

interface BackupFile { id: string; name: string; part: string; modified: string }
interface BackupSet { stamp: string; files: BackupFile[]; complete: boolean }

export async function restoreList(db: any): Promise<{ ok: boolean; backups?: BackupSet[]; error?: string }> {
  // Read-only lookup: never create the folder here, so no auto-create permission is needed to list.
  const root = await driveLs(db);
  if (!root.ok) return { ok: false, error: root.error };
  const bf = root.items.find((it) => it.folder && it.name === 'backups');
  if (!bf) return { ok: true, backups: [] };
  const ls = await driveLs(db, bf.id);
  if (!ls.ok) return { ok: false, error: ls.error };
  const sets: Record<string, BackupFile[]> = {};
  for (const it of ls.items) {
    const m = FILE_RE.exec(it.name);
    if (!m) continue;
    (sets[m[1]] ??= []).push({ id: it.id, name: it.name, part: m[2], modified: it.modified });
  }
  const backups = Object.entries(sets)
    .map(([stamp, files]) => ({ stamp, files: files.sort((a, b) => a.part.localeCompare(b.part)), complete: files.length === Object.keys(PARTS).length }))
    .sort((a, b) => b.stamp.localeCompare(a.stamp));
  return { ok: true, backups };
}

async function readPart(db: any, file: BackupFile): Promise<{ ok: boolean; json?: Doc; hash?: string; error?: string }> {
  const r = await driveInline(db, file.id);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.kind !== 'text') return { ok: false, error: `${file.name} is not a text backup` };
  if (r.data.length > 120_000) return { ok: false, error: `${file.name} is too large for one restore part` };
  let j: Doc;
  try {
    j = JSON.parse(r.data);
  } catch {
    return { ok: false, error: `${file.name} is not valid JSON` };
  }
  if (j.kind !== `jarvis-backup-${file.part}` || typeof j.data !== 'object' || !j.data) {
    return { ok: false, error: `${file.name} is not a JARVIS ${file.part} backup` };
  }
  return { ok: true, json: j, hash: sha(r.data) };
}

export function buildPlan(parsed: Array<{ part: string; json: Doc }>): Array<Doc> {
  const plan: Doc[] = [];
  for (const { part, json } of parsed) {
    for (const [key, col] of Object.entries(PARTS[part] ?? {})) {
      const docs = Array.isArray(json.data?.[key]) ? (json.data[key] as Doc[]) : [];
      plan.push({ part, key, collection: col, docs: docs.length, sample: docs.slice(0, 5).map((d) => String(d?.id ?? '?')) });
    }
  }
  return plan;
}

/** Preview what a restore would replace. Nothing changes until the exact payload hash is approved. */
export async function restorePropose(db: any, stampRaw: unknown): Promise<Doc> {
  const stamp = String(stampRaw ?? '');
  if (!/^\d{12}$/.test(stamp)) return { ok: false, error: 'bad backup stamp' };
  const l = await restoreList(db);
  if (!l.ok) return { ok: false, error: l.error };
  const set = (l.backups ?? []).find((b) => b.stamp === stamp);
  if (!set) return { ok: false, error: 'backup not found' };
  if (!set.complete) return { ok: false, error: `incomplete backup (${set.files.length}/${Object.keys(PARTS).length} parts)` };
  const parsed: Array<{ part: string; fileId: string; name: string; json: Doc; hash: string }> = [];
  for (const f of set.files) {
    const p = await readPart(db, f);
    if (!p.ok) return { ok: false, error: p.error };
    parsed.push({ part: f.part, fileId: f.id, name: f.name, json: p.json!, hash: p.hash! });
  }
  const plan = buildPlan(parsed);
  const payload = { stamp, files: parsed.map((p) => ({ id: p.fileId, name: p.name, sha256: p.hash })), plan };
  const hash = sha(canon(payload));
  const id = 'restore-' + crypto.randomBytes(6).toString('hex');
  await db.collection('restore_actions').insertOne({ _id: id, status: 'pending_approval', createdAt: new Date().toISOString(), payload, hash });
  await brainAudit(db, 'restore_proposed', id, `backup ${stamp}: ${plan.map((p) => `${p.collection}=${p.docs}`).join(' ')}`.slice(0, 150));
  return { ok: true, id, hash, plan, stamp };
}

/** Apply only with the exact preview hash, and only if every file is byte-identical to the preview. */
export async function restoreDecide(db: any, idRaw: unknown, approve: boolean, hashRaw: unknown): Promise<Doc> {
  const a: Doc | null = await db.collection('restore_actions').findOne({ _id: String(idRaw ?? '') });
  if (!a || a.status !== 'pending_approval') return { ok: false, error: 'restore is not waiting for approval' };
  if (Date.now() - new Date(a.createdAt).getTime() > PENDING_MINUTES * 60_000) {
    await db.collection('restore_actions').updateOne({ _id: a._id }, { $set: { status: 'expired' } });
    return { ok: false, error: 'this restore preview expired, propose again' };
  }
  if (!approve) {
    await db.collection('restore_actions').updateOne({ _id: a._id }, { $set: { status: 'rejected' } });
    await brainAudit(db, 'restore_rejected', a._id, `backup ${a.payload.stamp}`);
    return { ok: true };
  }
  const hash = String(hashRaw ?? '');
  if (!hash || hash !== a.hash) return { ok: false, error: 'approval must carry the hash of the exact payload shown' };
  const parsed: Array<{ part: string; json: Doc }> = [];
  for (const f of a.payload.files as Array<{ id: string; name: string; sha256: string }>) {
    const r = await driveInline(db, f.id);
    if (!r.ok || r.kind !== 'text') return { ok: false, error: `cannot re-read ${f.name}` };
    if (sha(r.data) !== f.sha256) return { ok: false, error: `${f.name} changed since the preview; propose again` };
    const m = FILE_RE.exec(f.name);
    parsed.push({ part: m ? m[2] : '', json: JSON.parse(r.data) });
  }
  const applied: string[] = [];
  for (const { part, json } of parsed) {
    for (const [key, col] of Object.entries(PARTS[part] ?? {})) {
      const docs = (Array.isArray(json.data?.[key]) ? (json.data[key] as Doc[]) : []).map((d) => cleanDoc(d)).filter((d) => typeof d.id === 'string' && d.id);
      await db.collection(col).deleteMany({});
      if (docs.length) await db.collection(col).insertMany(docs.map((d) => { const { id, ...rest } = d; return { _id: id, ...rest }; }));
      applied.push(`${col}=${docs.length}`);
    }
  }
  const result = applied.join(' ');
  await db.collection('restore_actions').updateOne({ _id: a._id }, { $set: { status: 'done', finishedAt: new Date().toISOString(), result: result.slice(0, 300) } });
  await brainAudit(db, 'restore_applied', a._id, `backup ${a.payload.stamp}: ${result}`.slice(0, 150));
  return { ok: true, applied };
}
