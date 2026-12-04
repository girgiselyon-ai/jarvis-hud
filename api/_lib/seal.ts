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
  if (current.length >= 32) out.push({ version: Number.isFinite(version) && version > 0 ? version : SEAL_CURRENT_VERSION, key: deriveKey(current) });
  const previous = String(env.JARVIS_MASTER_KEY_PREVIOUS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 32);
  previous.forEach((raw, i) => out.push({ version: Math.max(1, (Number.isFinite(version) && version > 0 ? version : 1) - 1 - i), key: deriveKey(raw) }));
  return out;
}

export function seal(aad: string, secret: string, key: Buffer, version: number = SEAL_CURRENT_VERSION): SealedRecord {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64'), v: version };
}

/** Open one record. The record's own version is tried first, then every other known key. */
export function open(rec: Doc, aad: string, keys: Array<{ version: number; key: Buffer }>): string {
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

/** True when this record was sealed by an older key and should be re-sealed. */
export const needsRotate = (rec: Doc, currentVersion: number = SEAL_CURRENT_VERSION): boolean => (Number(rec?.v) > 0 ? Number(rec.v) : 1) !== currentVersion;

/** Re-seal one record's plaintext under the newest key. Returns the fields to store. */
export function reseal(rec: Doc, aad: string, plaintext: string, keys: Array<{ version: number; key: Buffer }>): SealedRecord {
  const newest = keys[0];
  if (!newest) throw new Error('no master key configured');
  return seal(aad, plaintext, newest.key, newest.version);
}
