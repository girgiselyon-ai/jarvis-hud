/** Sealing and opening saved secrets, with a version on every record so the master key can be rotated.
 *
 *  Today one key is derived from JARVIS_MASTER_KEY and every saved secret is sealed with it. This module keeps
 *  the same cipher, the same key derivation and the same AAD, so records written before it existed still open:
 *  a record without a version is treated as version 1.
 *
 *  Rotating means: a new key becomes version N+1, the old one is kept in JARVIS_MASTER_KEY_PREVIOUS, and every
 *  record is re-sealed one at a time. Opening always tries the record's own version first and then the rest of
 *  the known keys, so a rotation that stops halfway still leaves every saved secret readable.
 */
import crypto from 'node:crypto';

type Doc = Record<string, any>;

export const SEAL_CURRENT_VERSION = 1;

/** Same derivation the app has always used, so old records keep opening. */
export const deriveKey = (raw: string): Buffer => crypto.scryptSync(raw, 'jarvis-net-v1', 32);

export interface SealedRecord {
  iv: string;
  tag: string;
  ct: string;
  /** Which master key sealed this record. Absent on records written before versions existed = 1. */
  v?: number;
}

/** The keys we know, newest first: {version, key}. JARVIS_MASTER_KEY is current; PREVIOUS holds older ones. */
export function knownKeys(env: Record<string, string | undefined> = process.env): Array<{ version: number; key: Buffer }> {
  const out: Array<{ version: number; key: Buffer }> = [];
  const current = String(env.JARVIS_MASTER_KEY ?? '').trim();
  const version = Number(env.JARVIS_MASTER_KEY_VERSION ?? SEAL_CURRENT_VERSION);
  const v = Number.isFinite(version) && version > 0 ? version : SEAL_CURRENT_VERSION;
  // The key a rotation is moving TO. It is accepted for opening, and it is what re-sealing writes with.
  // OPS RULE, do not tidy this away: JARVIS_MASTER_KEY must NEVER be deleted from the deployment, and neither
  // may JARVIS_MASTER_KEY_NEXT once it has been written. JARVIS_MASTER_KEY is the legacy opener for every record
  // sealed before the 2026-12-04 rotation, and NEXT holds the key those records were moved to. Deleting either
  // one makes the records sealed under it permanently unreadable, because the store keeps only the ciphertext.
  // The same rule is written in docs/vault-keys.md.
  const next = String(env.JARVIS_MASTER_KEY_NEXT ?? '').trim();
  if (next.length >= 32) out.push({ version: v + 1, key: deriveKey(next) });
  if (current.length >= 32) out.push({ version: v, key: deriveKey(current) });
  const previous = String(env.JARVIS_MASTER_KEY_PREVIOUS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);
  previous.forEach((raw, i) => out.push({ version: Math.max(1, v - 1 - i), key: deriveKey(raw) }));
  return out;
}

export function seal(aad: string, secret: string, key: Buffer, version: number = SEAL_CURRENT_VERSION): SealedRecord {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64'), v: version };
}

/** Open one record. The record's own version is tried first, then every other known key, and when a rotation
 *  has left the previous seal beside the new one (`prev`) that is tried last. */
export function open(rec: Doc, aad: string, keys: Array<{ version: number; key: Buffer }>): string {
  try {
    return openOne(rec, aad, keys);
  } catch (e) {
    if (rec?.prev) return openOne(rec.prev as Doc, aad, keys);
    throw e;
  }
}

function openOne(rec: Doc, aad: string, keys: Array<{ version: number; key: Buffer }>): string {
  if (!rec || !rec.iv || !rec.tag || !rec.ct) throw new Error('sealed record is incomplete');
  const own = Number(rec.v) > 0 ? Number(rec.v) : 1;
  const ordered = [...keys].sort((a, b) => (a.version === own ? -1 : b.version === own ? 1 : b.version - a.version));
  let lastErr: unknown = null;
  for (const k of ordered) {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', k.key, Buffer.from(rec.iv, 'base64'));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(Buffer.from(rec.tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(rec.ct, 'base64')), d.final()]).toString('utf8');
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`cannot open a sealed secret: ${lastErr instanceof Error ? lastErr.message : 'no key fits'}`);
}

/** Does the record's OWN seal open with exactly this key, with nothing else available? This is the check that
 *  makes a switch safe: "it opens" can still mean the old seal opened, this cannot. */
export function opensWithOnly(rec: Doc, aad: string, key: { version: number; key: Buffer }): boolean {
  if (!rec || !rec.iv || !rec.tag || !rec.ct) return false;
  try {
    openOne(rec, aad, [key]);
    return true;
  } catch {
    return false;
  }
}

/** Re-seal a record under the newest key, keeping the old seal beside it so nothing is lost until the switch
 *  is verified. `now` is passed in so a test can freeze it. */
export function resealAdditive(rec: Doc, aad: string, keys: Array<{ version: number; key: Buffer }>, now: string = new Date().toISOString()): SealedRecord & { prev: Doc; rotatedAt: string } {
  const newest = keys[0];
  if (!newest) throw new Error('no master key configured');
  const plaintext = open(rec, aad, keys);
  const fresh = seal(aad, plaintext, newest.key, newest.version);
  return { ...fresh, prev: { iv: rec.iv, tag: rec.tag, ct: rec.ct, v: Number(rec.v) > 0 ? Number(rec.v) : 1 }, rotatedAt: now };
}

/** True when this record was sealed by an older key and should be re-sealed. */
export const needsRotate = (rec: Doc, currentVersion: number = SEAL_CURRENT_VERSION): boolean => (Number(rec?.v) > 0 ? Number(rec.v) : 1) !== currentVersion;

/** Re-seal one record's plaintext under the newest key. Returns the fields to store. */
export function reseal(rec: Doc, aad: string, plaintext: string, keys: Array<{ version: number; key: Buffer }>): SealedRecord {
  const newest = keys[0];
  if (!newest) throw new Error('no master key configured');
  return seal(aad, plaintext, newest.key, newest.version);
}
