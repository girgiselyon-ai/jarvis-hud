import crypto from 'node:crypto';

/**
 * First-run setup for the owner of one JARVIS instance.
 * The owner sets their own passcode at first use; only a scrypt hash is stored,
 * never the passcode itself, and nothing here is ever logged.
 * The creator identity (Elyon and Lucy) is a separate, permanent foundation and
 * is not part of this record.
 */
export interface PasscodeRecord { algo: 'scrypt'; salt: string; hash: string }
export interface OwnerRecord { name: string; passcode: PasscodeRecord; recoveryHash: string; createdAt: string }

export const PASSCODE_MIN = 8;
const WEAK = new Set(['password', 'passcode', '12345678', '123456789', 'qwertyui', 'jarvis12', 'letmein1', '11111111', 'iloveyou']);

/** Returns an error message, or null when the name is usable. */
export function validateOwnerName(name: string): string | null {
  const n = name.trim();
  if (n.length < 2) return 'The owner name needs at least 2 characters.';
  if (n.length > 40) return 'The owner name can be at most 40 characters.';
  if (!/^[\p{L}\p{N} .'’-]+$/u.test(n)) return 'Use letters, numbers, spaces, dots, apostrophes or hyphens.';
  return null;
}

/** Returns an error message, or null when the passcode is usable. */
export function validatePasscode(passcode: string): string | null {
  if (passcode.length < PASSCODE_MIN) return `The passcode needs at least ${PASSCODE_MIN} characters.`;
  if (passcode.length > 200) return 'The passcode can be at most 200 characters.';
  if (WEAK.has(passcode.toLowerCase())) return 'That passcode is too common. Choose another.';
  if (/^(.)\1+$/.test(passcode)) return 'The passcode cannot be one repeated character.';
  return null;
}

export function hashPasscode(passcode: string, salt: string = crypto.randomBytes(16).toString('hex')): PasscodeRecord {
  const hash = crypto.scryptSync(passcode, salt, 32).toString('hex');
  return { algo: 'scrypt', salt, hash };
}

/** Timing-safe comparison of a typed passcode against the stored hash. */
export function verifyPasscode(passcode: string, rec: PasscodeRecord): boolean {
  if (!rec || rec.algo !== 'scrypt' || !rec.salt || !rec.hash) return false;
  const h = crypto.scryptSync(passcode, rec.salt, 32);
  const stored = Buffer.from(rec.hash, 'hex');
  if (stored.length !== h.length) return false;
  return crypto.timingSafeEqual(h, stored);
}

/** A one-time recovery code, shown once at setup and stored only as a hash. */
export function newRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

export function hashRecovery(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function verifyRecovery(code: string, storedHash: string): boolean {
  const a = Buffer.from(hashRecovery(code));
  const b = Buffer.from(String(storedHash ?? ''));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** First run means no owner record exists yet for this instance. */
export function setupState(owner: { name?: string; passcode?: PasscodeRecord } | null | undefined): 'needs_setup' | 'ready' {
  if (!owner || !owner.passcode?.hash || !owner.name) return 'needs_setup';
  return 'ready';
}

/** An instance that already has a server passcode is owned the old way: never show it first-run setup, so nobody is locked out. */
export function needsSetup(owner: { name?: string; passcode?: PasscodeRecord } | null | undefined, envPasscodeConfigured: boolean): boolean {
  if (envPasscodeConfigured) return false;
  return setupState(owner) === 'needs_setup';
}

/** The honest recovery story, shown on the setup screen. */
export function recoveryNote(): string {
  return 'Save the recovery code shown after setup. It is the only way back in without the passcode: '
    + 'it lets you set a new passcode. It is stored only as a hash, so nobody can read it back for you. '
    + 'If it is lost too, the instance has to be reset by whoever runs the server. There is no hidden bypass.';
}
