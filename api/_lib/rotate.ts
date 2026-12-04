import { knownKeys, open, resealAdditive, opensWithOnly } from './seal.js';

type Doc = Record<string, any>;

/** Every collection in the app that holds a sealed secret, with the AAD its record was sealed under.
 *  drive_conn appears with two AADs because the combined Google consent wrote it as 'gworkspace' once. */
export const SECRET_SETS: Array<{ collection: string; aads: string[]; idFrom: '_id' }> = [
  { collection: 'net_credentials', aads: ['__id__'], idFrom: '_id' },
  { collection: 'drive_conn', aads: ['drive', 'gworkspace'], idFrom: '_id' },
  { collection: 'gw_conn', aads: ['gworkspace'], idFrom: '_id' },
  { collection: 'gw_products', aads: ['gworkspace'], idFrom: '_id' },
];

export interface RotateRecord {
  collection: string;
  id: string;
  open: boolean;
  sealedVersion: number | null;
  /** True only when the record's OWN seal opens with the newest key alone, nothing else available. */
  strictNewest: boolean;
  hasPrev: boolean;
  resealed?: boolean;
  error?: string;
}

export interface RotateReport {
  ok: boolean;
  apply: boolean;
  stopped: boolean;
  newestVersion: number;
  keyCount: number;
  error?: string;
  records: RotateRecord[];
}

const sealedVersionOf = (rec: Doc | null): number | null => (rec && rec.ct ? (Number(rec.v) > 0 ? Number(rec.v) : 1) : null);

async function load(db: any, set: { collection: string }): Promise<Doc[]> {
  const rows = (await db.collection(set.collection).find({}).toArray()) as Doc[];
  return rows.filter((r) => r && r.ct);
}

/** Open a record under any AAD the collection may have used. */
function openAny(rec: Doc, aads: string[], id: string, keys: Array<{ version: number; key: Buffer }>): string {
  let last: unknown = null;
  for (const aad of aads) {
    try {
      return open(rec, aad === '__id__' ? id : aad, keys);
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error('record did not open');
}

/** Rotate every sealed secret onto the newest key. Phase 1 opens EVERY record and returns without writing
 *  anything if a single one fails; phase 2 (apply only) re-seals each one and keeps the old seal beside it. */
export async function rotateSecrets(db: any, opts: { apply: boolean }): Promise<RotateReport> {
  const keys = knownKeys();
  const base: RotateReport = { ok: false, apply: opts.apply, stopped: false, newestVersion: keys[0]?.version ?? 0, keyCount: keys.length, records: [] };
  if (keys.length < 2) return { ...base, error: 'a rotation needs a second key: set JARVIS_MASTER_KEY_NEXT (or PREVIOUS) beside the current one' };
  const records: RotateRecord[] = [];
  for (const set of SECRET_SETS) {
    for (const rec of await load(db, set)) {
      const id = String(rec._id);
      const row: RotateRecord = { collection: set.collection, id, open: false, sealedVersion: sealedVersionOf(rec), strictNewest: false, hasPrev: !!rec.prev };
      try {
        openAny(rec, set.aads, id, keys);
        row.open = true;
        row.strictNewest = set.aads.some((aad) => opensWithOnly(rec, aad === '__id__' ? id : aad, keys[0]));
      } catch (e) {
        row.error = e instanceof Error ? e.message : 'open failed';
      }
      records.push(row);
    }
  }
  const failed = records.filter((r) => !r.open);
  if (failed.length) return { ...base, stopped: true, records, error: `${failed.length} record(s) did not open; nothing was written` };
  if (!opts.apply) return { ...base, ok: true, records };
  for (const row of records) {
    const set = SECRET_SETS.find((s) => s.collection === row.collection)!;
    const rec = (await db.collection(set.collection).findOne({ _id: row.id })) as Doc | null;
    if (!rec) continue;
    let sealed: any = null;
    let aadUsed = '';
    for (const aad of set.aads) {
      const aadName = aad === '__id__' ? row.id : aad;
      try {
        sealed = resealAdditive(rec, aadName, keys);
        aadUsed = aadName;
        break;
      } catch {
        /* try the next AAD */
      }
    }
    if (!sealed) {
      row.error = 're-seal failed; left untouched';
      continue;
    }
    await db.collection(set.collection).updateOne({ _id: row.id }, { $set: { iv: sealed.iv, tag: sealed.tag, ct: sealed.ct, v: sealed.v, prev: sealed.prev, rotatedAt: sealed.rotatedAt, aad: aadUsed } });
    row.resealed = true;
    row.strictNewest = true;
    row.hasPrev = true;
    row.sealedVersion = Number(sealed.v);
  }
  const resealed = records.filter((r) => r.resealed);
  return { ...base, ok: resealed.length === records.length, records };
}

/** Verify, per record, that the newest key alone opens the record's own seal. Nothing is written. */
export async function verifyRotation(db: any): Promise<RotateReport> {
  const keys = knownKeys();
  const base: RotateReport = { ok: false, apply: false, stopped: false, newestVersion: keys[0]?.version ?? 0, keyCount: keys.length, records: [] };
  if (!keys.length) return { ...base, error: 'no master key configured' };
  const records: RotateRecord[] = [];
  for (const set of SECRET_SETS) {
    for (const rec of await load(db, set)) {
      const id = String(rec._id);
      const row: RotateRecord = { collection: set.collection, id, open: false, sealedVersion: sealedVersionOf(rec), strictNewest: false, hasPrev: !!rec.prev };
      try {
        openAny(rec, set.aads, id, keys);
        row.open = true;
      } catch (e) {
        row.error = e instanceof Error ? e.message : 'open failed';
      }
      row.strictNewest = set.aads.some((aad) => opensWithOnly(rec, aad === '__id__' ? id : aad, keys[0]));
      records.push(row);
    }
  }
  return { ...base, ok: records.every((r) => r.open && r.strictNewest), records };
}
