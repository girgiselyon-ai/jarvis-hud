import crypto from 'node:crypto';
import { dlp } from './gateway.js';

type Doc = Record<string, any>;

/** The only things a device may ever be asked to do. Checked here and again inside the companion. */
export const WHITELIST = {
  ping: 'reply pong (checks the link)',
  system_info: 'read OS, uptime and load (read only)',
  notify: 'show a short text notice',
  open_url: 'open an https link in the default browser',
} as const;
export type CommandType = keyof typeof WHITELIST;

export const PAIR_MINUTES = 10;
export const APPROVAL_SECONDS = 120;
const MAX_PENDING = 10;

export const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (): string => Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const newToken = (): string => 'dev_' + crypto.randomBytes(32).toString('base64url');

export function validateCommand(type: unknown, args: unknown): { ok: true; type: CommandType; args: Doc } | { ok: false; error: string } {
  const t = String(type);
  if (!(t in WHITELIST)) return { ok: false, error: 'command not on the whitelist' };
  const a: Doc = args && typeof args === 'object' ? (args as Doc) : {};
  if (t === 'notify') {
    const text = String(a.text ?? '').trim();
    if (!text || text.length > 120) return { ok: false, error: 'notice text must be 1-120 characters' };
    const f = dlp(text);
    if (!f.clean) return { ok: false, error: `blocked by DLP (${f.findings.join(', ')})` };
    return { ok: true, type: 'notify', args: { text } };
  }
  if (t === 'open_url') {
    let u: URL;
    try {
      u = new URL(String(a.url ?? ''));
    } catch {
      return { ok: false, error: 'not a valid URL' };
    }
    if (u.protocol !== 'https:' || u.username || u.password) return { ok: false, error: 'https links without credentials only' };
    if (u.href.length > 300) return { ok: false, error: 'URL too long' };
    return { ok: true, type: 'open_url', args: { url: u.href } };
  }
  return { ok: true, type: t as CommandType, args: {} };
}

const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
};

export async function createPairCode(db: any): Promise<{ code: string; expiresAt: string }> {
  const code = newCode();
  const expiresAt = new Date(Date.now() + PAIR_MINUTES * 60000).toISOString();
  await db.collection('dev_pairing').insertOne({ _id: sha(code), expiresAt, used: false, createdAt: new Date().toISOString() });
  await audit(db, 'device_pair_code', 'companion', `valid ${PAIR_MINUTES} min`);
  return { code, expiresAt };
}

export async function pairDevice(db: any, code: string, name: string): Promise<{ ok: true; token: string; deviceId: string } | { ok: false; error: string }> {
  const since = new Date(Date.now() - 10 * 60000).toISOString();
  const fails = (await db.collection('net_audit').find({ type: 'device_pair_failed' }).toArray()).filter((a: Doc) => a.at >= since).length;
  if (fails >= 10) return { ok: false, error: 'too many wrong codes, wait 10 minutes' };
  const rec: Doc | null = await db.collection('dev_pairing').findOne({ _id: sha(String(code).trim().toUpperCase()) });
  if (!rec || rec.used || rec.expiresAt < new Date().toISOString()) {
    await audit(db, 'device_pair_failed', 'companion', 'bad or expired code');
    return { ok: false, error: 'invalid or expired code' };
  }
  await db.collection('dev_pairing').updateOne({ _id: rec._id }, { $set: { used: true } });
  const token = newToken();
  const id = 'dev-' + crypto.randomBytes(6).toString('hex');
  const clean = String(name || 'device').replace(/[^\w .-]/g, '').slice(0, 30) || 'device';
  await db.collection('dev_devices').insertOne({ _id: id, name: clean, tokenHash: sha(token), createdAt: new Date().toISOString(), lastSeen: null, revoked: false });
  await audit(db, 'device_paired', id, clean);
  return { ok: true, token, deviceId: id };
}

export async function authDevice(db: any, token: string): Promise<Doc | null> {
  if (!token.startsWith('dev_')) return null;
  const d: Doc | null = await db.collection('dev_devices').findOne({ tokenHash: sha(token) });
  return d && !d.revoked ? d : null;
}

export async function queueCommand(db: any, deviceId: string, type: unknown, args: unknown): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const dev: Doc | null = await db.collection('dev_devices').findOne({ _id: deviceId });
  if (!dev || dev.revoked) return { ok: false, error: 'unknown or revoked device' };
  const v = validateCommand(type, args);
  if (!v.ok) return v;
  const pending = (await db.collection('dev_commands').find({ status: 'pending_approval' }).toArray()).length;
  if (pending >= MAX_PENDING) return { ok: false, error: 'too many commands waiting for approval' };
  const id = 'cmd-' + crypto.randomBytes(6).toString('hex');
  await db.collection('dev_commands').insertOne({ _id: id, deviceId, type: v.type, args: v.args, status: 'pending_approval', createdAt: new Date().toISOString() });
  await audit(db, 'device_command_queued', id, `${v.type} -> ${dev.name}`);
  return { ok: true, id };
}

export async function decideCommand(db: any, id: string, approve: boolean): Promise<{ ok: boolean; error?: string }> {
  const c: Doc | null = await db.collection('dev_commands').findOne({ _id: id });
  if (!c || c.status !== 'pending_approval') return { ok: false, error: 'command is not waiting for approval' };
  const set = approve ? { status: 'approved', approvedAt: new Date().toISOString(), approvedUntil: new Date(Date.now() + APPROVAL_SECONDS * 1000).toISOString() } : { status: 'rejected' };
  await db.collection('dev_commands').updateOne({ _id: id }, { $set: set });
  await audit(db, approve ? 'device_command_approved' : 'device_command_rejected', id, c.type);
  return { ok: true };
}

export async function revokeDevice(db: any, id: string): Promise<boolean> {
  const d: Doc | null = await db.collection('dev_devices').findOne({ _id: id });
  if (!d) return false;
  await db.collection('dev_devices').updateOne({ _id: id }, { $set: { revoked: true, revokedAt: new Date().toISOString() } });
  for (const c of await db.collection('dev_commands').find({ deviceId: id, status: { $in: ['pending_approval', 'approved'] } }).toArray()) {
    await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'canceled' } });
  }
  await audit(db, 'device_revoked', id, d.name);
  return true;
}

/** A device only ever receives approved, unexpired, whitelisted commands, once each. */
export async function pollCommands(db: any, dev: Doc): Promise<Array<{ id: string; type: string; args: Doc }>> {
  await db.collection('dev_devices').updateOne({ _id: dev._id }, { $set: { lastSeen: new Date().toISOString() } });
  const now = new Date().toISOString();
  const out: Array<{ id: string; type: string; args: Doc }> = [];
  for (const c of await db.collection('dev_commands').find({ deviceId: dev._id, status: 'approved' }).toArray()) {
    if (c.approvedUntil < now) {
      await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'expired' } });
      await audit(db, 'device_command_expired', c._id, c.type);
      continue;
    }
    const v = validateCommand(c.type, c.args);
    if (!v.ok) continue;
    await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'delivered', deliveredAt: now } });
    out.push({ id: c._id, type: v.type, args: v.args });
  }
  return out;
}

export async function reportResult(db: any, dev: Doc, id: string, ok: boolean, result: unknown): Promise<boolean> {
  const c: Doc | null = await db.collection('dev_commands').findOne({ _id: id });
  if (!c || c.deviceId !== dev._id || c.status !== 'delivered') return false;
  const text = JSON.stringify(result ?? '').slice(0, 2000);
  await db.collection('dev_commands').updateOne({ _id: id }, { $set: { status: ok ? 'done' : 'failed', result: text, finishedAt: new Date().toISOString() } });
  await audit(db, ok ? 'device_command_done' : 'device_command_failed', id, c.type);
  return true;
}
