import crypto from 'node:crypto';
import { getDb } from './db.js';

export const IDLE_MINUTES = 30;
let idleCache = { v: IDLE_MINUTES, at: 0 };

export async function getIdleMinutes(): Promise<number> {
  if (Date.now() - idleCache.at < 30_000) return idleCache.v;
  try {
    const db = await getDb();
    const st: any = await db?.collection<any>('settings').findOne({ _id: 'main' });
    const n = Number(st?.idleMinutes);
    idleCache = { v: Number.isFinite(n) && n >= 5 ? Math.min(240, n) : IDLE_MINUTES, at: Date.now() };
  } catch {
    idleCache.at = Date.now();
  }
  return idleCache.v;
}
const ABSOLUTE_HOURS = 24 * 7;
const COOKIE = 'jv_sid';

export interface SessionDoc {
  _id: string;
  csrf: string;
  createdAt: Date;
  lastSeen: Date;
  revoked: boolean;
  ua: string;
}

export const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');

/** Signing key for the session cookie. It lives in the store, created once, so every serverless instance
 *  verifies the same signature; a restarted process never invalidates a live session. */
let sigCache: string | null = null;
async function signKey(): Promise<string> {
  if (sigCache) return sigCache;
  const db = await getDb();
  if (!db) throw new Error('no db');
  const col = db.collection<any>('settings');
  let doc: any = await col.findOne({ _id: 'sessionKey' });
  if (!doc?.secret) {
    try {
      await col.insertOne({ _id: 'sessionKey', secret: crypto.randomBytes(32).toString('base64url'), createdAt: new Date().toISOString() });
    } catch {
      /* another instance created it first; read theirs below */
    }
    doc = await col.findOne({ _id: 'sessionKey' });
  }
  const secret = String(doc?.secret ?? '');
  if (!secret) throw new Error('no session key');
  sigCache = secret;
  return secret;
}

/** The cookie carries `<token>.<hmac>`: a value the browser or a script made up is refused before any lookup. */
export async function signSid(token: string): Promise<string> {
  return crypto.createHmac('sha256', await signKey()).update(token).digest('base64url');
}

async function verifySid(raw: string): Promise<string | null> {
  const cut = raw.lastIndexOf('.');
  if (cut <= 0) return null;
  const token = raw.slice(0, cut);
  const sig = raw.slice(cut + 1);
  if (!token || !sig) return null;
  const want = await signSid(token);
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? token : null;
}

/** A write from another origin is refused. A client that sends no Origin at all (curl, a script, a native
 *  app) still has to present the CSRF token, so this is a second lock, not the only one. */
export function sameOrigin(req: any): boolean {
  const origin = String(req.headers?.origin ?? '').trim();
  if (!origin) return true;
  let host = '';
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const seen = String(req.headers?.['x-forwarded-host'] ?? req.headers?.host ?? '').split(',')[0].trim().toLowerCase();
  return !!host && !!seen && host === seen;
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(sha(a));
  const y = Buffer.from(sha(b));
  return crypto.timingSafeEqual(x, y);
}

function readCookie(req: any): string {
  const raw = String(req.headers?.cookie ?? '');
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}

export function setCookie(res: any, value: string, maxAgeSec: number): void {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`);
}

export async function createSession(req: any, res: any): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error('no db');
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const now = new Date();
  await db.collection<SessionDoc>('sessions').insertOne({
    _id: sha(token),
    csrf,
    createdAt: now,
    lastSeen: now,
    revoked: false,
    ua: String(req.headers?.['user-agent'] ?? '').slice(0, 120),
  });
  setCookie(res, `${token}.${await signSid(token)}`, ABSOLUTE_HOURS * 3600);
  return csrf;
}

/** Returns the live session, or null. Enforces idle timeout, absolute lifetime, revocation and CSRF on writes. */
export async function getSession(req: any, checkCsrf: boolean): Promise<SessionDoc | null> {
  const token = await verifySid(readCookie(req));
  if (!token) return null;
  const db = await getDb();
  if (!db) return null;
  const col = db.collection<SessionDoc>('sessions');
  const s = await col.findOne({ _id: sha(token) });
  if (!s || s.revoked) return null;
  const now = Date.now();
  const idle = await getIdleMinutes();
  if (now - s.lastSeen.getTime() > idle * 60_000 || now - s.createdAt.getTime() > ABSOLUTE_HOURS * 3_600_000) {
    await col.updateOne({ _id: s._id }, { $set: { revoked: true } });
    return null;
  }
  if (checkCsrf && !safeEqual(String(req.headers?.['x-csrf-token'] ?? ''), s.csrf)) return null;
  if (now - s.lastSeen.getTime() > 30_000) await col.updateOne({ _id: s._id }, { $set: { lastSeen: new Date() } });
  return s;
}

/** Guard for API routes. Sends 401 and returns null when not allowed. */
export async function requireSession(req: any, res: any): Promise<SessionDoc | null> {
  try {
    const needCsrf = !['GET', 'HEAD', 'OPTIONS'].includes(String(req.method));
    if (needCsrf && !sameOrigin(req)) {
      res.status(403).json({ error: 'cross-origin request refused' });
      return null;
    }
    const s = await getSession(req, needCsrf);
    if (!s) {
      res.status(401).json({ error: 'Passcode required' });
      return null;
    }
    return s;
  } catch {
    res.status(503).json({ error: 'Session store unavailable' });
    return null;
  }
}

export async function revoke(sid: string, all: boolean): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const col = db.collection<SessionDoc>('sessions');
  if (all) await col.updateMany({ revoked: false }, { $set: { revoked: true } });
  else await col.updateOne({ _id: sid }, { $set: { revoked: true } });
}
