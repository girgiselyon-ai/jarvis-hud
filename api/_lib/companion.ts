import crypto from 'node:crypto';
import { sha256, verifySavedArtifact } from './artifact-verify.js';
import { dlp } from './gateway.js';

type Doc = Record<string, any>;

export type Risk = 'low' | 'read' | 'high';
/** The only things a device may ever be asked to do. Every one needs a fresh APPROVE for its exact payload. */
export const WHITELIST = {
  ping: { risk: 'low', desc: 'reply pong (checks the link)' },
  system_info: { risk: 'low', desc: 'read OS, uptime and load' },
  notify: { risk: 'low', desc: 'show a short text notice' },
  open_url: { risk: 'low', desc: 'open an https link in the browser' },
  run_command: { risk: 'high', desc: 'run a shell command (30 s limit)' },
  file_read: { risk: 'read', desc: 'read a text file (first 2 KB shown)' },
  file_list: { risk: 'read', desc: 'list a folder' },
  file_write: { risk: 'high', desc: 'write or append a text file' },
  file_write_binary: { risk: 'high', desc: 'write an image file JARVIS created (sent as base64, decoded on the device; an existing file at the path is replaced)' },
  file_delete: { risk: 'high', desc: 'delete one file (never folders)' },
  open_app: { risk: 'high', desc: 'start an application' },
  input_type: { risk: 'high', desc: 'type text with the keyboard' },
  input_key: { risk: 'high', desc: 'press a key or shortcut' },
  mouse_click: { risk: 'high', desc: 'move the mouse and click' },
  screenshot: { risk: 'read', desc: 'capture the screen (shown to you only)' },
  browser_read: { risk: 'read', desc: 'open a public https page in a clean headless browser (no logins, no cookies) and return its visible text' },
  browser_shot: { risk: 'read', desc: 'open a public https page in a clean headless browser and take a picture of it (shown to you only)' },
  clipboard_get: { risk: 'read', desc: 'read the clipboard' },
  clipboard_set: { risk: 'high', desc: 'replace the clipboard text' },
} as const;
export type CommandType = keyof typeof WHITELIST;

export const PAIR_MINUTES = 10;
export const APPROVAL_SECONDS = 120;
const MAX_PENDING = 10;
const MAX_MODEL_PENDING = 3;
const MAX_IMAGE = 900_000;

export const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex');
/** Stable JSON (sorted keys). The companion has the same function and re-hashes what it receives. */
export const canon = (v: unknown): string => {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as Doc).sort().map((k) => JSON.stringify(k) + ':' + canon((v as Doc)[k])).join(',') + '}';
  return JSON.stringify(v) ?? 'null';
};
export const payloadHash = (id: string, deviceId: string, type: string, args: Doc): string => sha(canon({ id, deviceId, type, args }));
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (): string => Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const newToken = (): string => 'dev_' + crypto.randomBytes(32).toString('base64url');

const str = (v: unknown, max: number, min = 1): string | null => {
  const t = typeof v === 'string' ? v : '';
  return t.length >= min && t.length <= max && !t.includes('\u0000') ? t : null;
};
const absPath = (v: unknown): string | null => {
  const t = str(v, 260);
  return t && (/^[A-Za-z]:[\\/]/.test(t) || t.startsWith('/')) && !t.includes('\n') ? t : null;
};

/** Public https pages only: no credentials, no localhost, no private or raw-IP hosts (the browser runs on the user's own PC). */
export function publicHttpsUrl(v: unknown): URL | null {
  let u: URL;
  try { u = new URL(String(v ?? '')); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.href.length > 300) return null;
  if (u.port && u.port !== '443') return null;
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|corp|intranet|test|invalid|example)$/.test(h) && !h.endsWith('example.com') && !h.endsWith('example.org')) return null;
  return u;
}

export function validateCommand(type: unknown, args: unknown): { ok: true; type: CommandType; args: Doc } | { ok: false; error: string } {
  const t = String(type);
  if (!Object.hasOwn(WHITELIST, t)) return { ok: false, error: 'command not on the whitelist' };
  const a: Doc = args && typeof args === 'object' ? (args as Doc) : {};
  const done = (clean: Doc) => ({ ok: true as const, type: t as CommandType, args: clean });
  const bad = (error: string) => ({ ok: false as const, error });
  const dlpBlock = (text: string) => {
    const f = dlp(text);
    return f.clean ? null : bad(`blocked by DLP (${f.findings.join(', ')})`);
  };
  switch (t) {
    case 'notify': {
      const text = str(a.text, 120)?.trim();
      if (!text) return bad('notice text must be 1-120 characters');
      return dlpBlock(text) ?? done({ text });
    }
    case 'open_url': {
      let u: URL;
      try { u = new URL(String(a.url ?? '')); } catch { return bad('not a valid URL'); }
      if (u.protocol !== 'https:' || u.username || u.password) return bad('https links without credentials only');
      if (u.href.length > 300) return bad('URL too long');
      return done({ url: u.href });
    }
    case 'browser_read':
    case 'browser_shot': {
      const u = publicHttpsUrl(a.url);
      return u ? done({ url: u.href }) : bad('a public https page only (no login in the link, no localhost, no private or IP-address hosts)');
    }
    case 'run_command': {
      const command = str(a.command, 1000);
      if (!command?.trim()) return bad('command must be 1-1000 characters');
      const cwd = a.cwd === undefined || a.cwd === '' ? undefined : absPath(a.cwd);
      if (a.cwd && !cwd) return bad('cwd must be an absolute path');
      return dlpBlock(command) ?? done(cwd ? { command, cwd } : { command });
    }
    case 'file_read':
    case 'file_list':
    case 'file_delete': {
      const path = absPath(a.path);
      return path ? done({ path }) : bad('an absolute file path is required');
    }
    case 'file_write': {
      const path = absPath(a.path);
      const content = typeof a.content === 'string' ? a.content : null;
      if (!path) return bad('an absolute file path is required');
      if (content === null || content.length > 8000 || content.includes('\u0000')) return bad('content must be text up to 8000 characters');
      return dlpBlock(content) ?? done({ path, content, append: a.append === true });
    }
    case 'file_write_binary': {
      const path = absPath(a.path);
      const contentBase64 = typeof a.contentBase64 === 'string' ? a.contentBase64 : null;
      const mime = str(a.mime, 40);
      if (!path) return bad('an absolute file path is required');
      if (!contentBase64 || contentBase64.length > 900_000 || !/^[A-Za-z0-9+/=]+$/.test(contentBase64)) return bad('contentBase64 must be base64 up to 900,000 characters');
      const ext = mime ? ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' } as Record<string, string>)[mime] : undefined;
      if (!ext) return bad('only the image types JARVIS creates (png, jpg, webp, gif)');
      if (!path.toLowerCase().endsWith(ext)) return bad(`the file name must end with ${ext} for ${mime}`);
      return done({ path, contentBase64, mime });
    }
    case 'open_app': {
      const app = str(a.app, 100);
      return app && /^[\w .+()-]+$/.test(app) ? done({ app }) : bad('app name: letters, digits, space . + ( ) - only');
    }
    case 'input_type': {
      const text = str(a.text, 200);
      return text ? dlpBlock(text) ?? done({ text }) : bad('text must be 1-200 characters');
    }
    case 'input_key': {
      const key = str(a.key, 30)?.toLowerCase();
      return key && /^[a-z0-9]+(\+[a-z0-9]+){0,3}$/.test(key) ? done({ key }) : bad('key like enter, tab, ctrl+c, alt+tab');
    }
    case 'mouse_click': {
      const x = Number(a.x), y = Number(a.y);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x > 10000 || y > 10000) return bad('x and y must be whole screen pixels');
      const button = a.button === 'right' ? 'right' : 'left';
      return done({ x, y, button, double: a.double === true });
    }
    case 'clipboard_set': {
      const text = str(a.text, 2000);
      return text ? dlpBlock(text) ?? done({ text }) : bad('text must be 1-2000 characters');
    }
    default:
      return done({});
  }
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

export async function queueCommand(db: any, deviceId: string, type: unknown, args: unknown, source: 'user' | 'model' = 'user'): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const isCloud = deviceId === 'cloud';
  const dev: Doc | null = isCloud ? { _id: 'cloud', name: 'JARVIS cloud browser' } : await db.collection('dev_devices').findOne({ _id: deviceId });
  if (!dev || dev.revoked) return { ok: false, error: 'unknown or revoked device' };
  if (isCloud && type !== 'browser_read' && type !== 'browser_shot') return { ok: false, error: 'the cloud browser only reads or photographs public web pages' };
  const v = validateCommand(type, args);
  if (!v.ok) return v;
  // Per-device whitelist: when set, only the listed command types may be queued for this device.
  if (!isCloud && Array.isArray(dev.allow) && !dev.allow.includes(v.type)) {
    await audit(db, 'device_command_blocked', deviceId, `${v.type} is switched off for ${String(dev.name).slice(0, 40)}`);
    return { ok: false, error: `"${v.type}" is switched off for this device. Switch it on under 1 DEVICES > COMMANDS first.` };
  }
  const pending = (await db.collection('dev_commands').find({ status: 'pending_approval' }).toArray()).length;
  if (pending >= MAX_PENDING) return { ok: false, error: 'too many commands waiting for approval' };
  if (source === 'model') {
    const mp = (await db.collection('dev_commands').find({ status: 'pending_approval', source: 'model' }).toArray()).length;
    if (mp >= MAX_MODEL_PENDING) return { ok: false, error: 'too many model proposals waiting; the user must decide first' };
  }
  const id = 'cmd-' + crypto.randomBytes(6).toString('hex');
  const hash = payloadHash(id, deviceId, v.type, v.args);
  await db.collection('dev_commands').insertOne({ _id: id, deviceId, type: v.type, args: v.args, source, hash, status: 'pending_approval', createdAt: new Date().toISOString() });
  await audit(db, 'device_command_queued', id, `${v.type} -> ${dev.name} (${source}) ${hash.slice(0, 12)}`);
  return { ok: true, id };
}

export async function decideCommand(db: any, id: string, approve: boolean, hash = ''): Promise<{ ok: boolean; error?: string }> {
  const c: Doc | null = await db.collection('dev_commands').findOne({ _id: id });
  if (!c || c.status !== 'pending_approval') return { ok: false, error: 'command is not waiting for approval' };
  if (approve && (!c.hash || hash !== c.hash)) return { ok: false, error: 'approval must carry the hash of the exact payload shown' };
  const set = approve ? { status: 'approved', approvedAt: new Date().toISOString(), approvedHash: c.hash, approvedUntil: new Date(Date.now() + APPROVAL_SECONDS * 1000).toISOString() } : { status: 'rejected' };
  await db.collection('dev_commands').updateOne({ _id: id }, { $set: set });
  await audit(db, approve ? 'device_command_approved' : 'device_command_rejected', id, c.type);
  return { ok: true };
}

/** Per-device command whitelist. types omitted/null resets to the default (every whitelisted command). */
export async function setDeviceAllow(db: any, id: string, types: unknown): Promise<{ ok: boolean; error?: string }> {
  const d: Doc | null = await db.collection('dev_devices').findOne({ _id: id });
  if (!d || d.revoked) return { ok: false, error: 'unknown or revoked device' };
  if (types === null || types === undefined) {
    await db.collection('dev_devices').updateOne({ _id: id }, { $unset: { allow: '' } });
    await audit(db, 'device_allow_updated', id, `${String(d.name).slice(0, 40)}: all commands (default)`);
    return { ok: true };
  }
  if (!Array.isArray(types)) return { ok: false, error: 'types must be a list of command names' };
  const list = [...new Set(types.map((t) => String(t)))];
  if (list.some((t) => !Object.hasOwn(WHITELIST, t))) return { ok: false, error: 'only command names from the whitelist' };
  await db.collection('dev_devices').updateOne({ _id: id }, { $set: { allow: list } });
  await audit(db, 'device_allow_updated', id, `${String(d.name).slice(0, 40)}: ${list.length} command type(s) on`);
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
export async function pollCommands(db: any, dev: Doc): Promise<Array<{ id: string; type: string; args: Doc; hash: string }>> {
  await db.collection('dev_devices').updateOne({ _id: dev._id }, { $set: { lastSeen: new Date().toISOString() } });
  const now = new Date().toISOString();
  const out: Array<{ id: string; type: string; args: Doc; hash: string }> = [];
  for (const c of await db.collection('dev_commands').find({ deviceId: dev._id, status: 'approved' }).toArray()) {
    if (c.approvedUntil < now) {
      await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'expired' } });
      await audit(db, 'device_command_expired', c._id, c.type);
      continue;
    }
    const v = validateCommand(c.type, c.args);
    if (!v.ok || payloadHash(c._id, c.deviceId, c.type, c.args) !== c.approvedHash) {
      await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'canceled' } });
      await audit(db, 'device_command_hash_mismatch', c._id, c.type);
      continue;
    }
    await db.collection('dev_commands').updateOne({ _id: c._id }, { $set: { status: 'delivered', deliveredAt: now } });
    out.push({ id: c._id, type: v.type, args: v.args, hash: c.approvedHash });
  }
  return out;
}

/** Device output is untrusted data: DLP-checked, truncated, never fed back to the model or into another command. */
export async function reportResult(db: any, dev: Doc, id: string, ok: boolean, result: unknown, image?: unknown): Promise<boolean> {
  const c: Doc | null = await db.collection('dev_commands').findOne({ _id: id });
  if (!c || c.deviceId !== dev._id || c.status !== 'delivered') return false;
  let text = typeof result === 'string' ? result : JSON.stringify(result ?? '');
  const f = dlp(text);
  if (!f.clean) text = `[withheld by DLP: ${f.findings.join(', ')}]`;
  text = text.slice(0, c.type === 'browser_read' ? 6000 : 2000);
  const set: Doc = { status: ok ? 'done' : 'failed', result: text, finishedAt: new Date().toISOString() };
  if ((c.type === 'screenshot' || c.type === 'browser_shot') && ok && typeof image === 'string' && /^[A-Za-z0-9+/=]+$/.test(image) && image.length <= MAX_IMAGE) set.image = image;
  await db.collection('dev_commands').updateOne({ _id: id }, { $set: set });
  await audit(db, ok ? 'device_command_done' : 'device_command_failed', id, c.type);
  return true;
}

// ---- Files / viewer artifacts: things the user chose to keep. Shown as inert pixels or plain text, never executed. ----
export const ARTIFACT_MIMES: Record<string, 'image' | 'text'> = {
  'image/png': 'image', 'image/jpeg': 'image', 'image/webp': 'image', 'image/gif': 'image',
  'text/plain': 'text', 'text/markdown': 'text', 'application/json': 'text', 'text/csv': 'text',
};
export const MAX_ARTIFACT = 700_000;
const MAX_ARTIFACTS = 50;

export async function saveArtifact(db: any, input: { name: unknown; mime: unknown; data: unknown; source?: string }): Promise<{ ok: true; id: string; sha: string } | { ok: false; error: string }> {
  const mime = String(input.mime ?? '');
  const kind = ARTIFACT_MIMES[mime];
  if (!kind) return { ok: false, error: 'type not supported (png, jpeg, webp, gif, plain text, markdown, json, csv)' };
  const name = String(input.name ?? 'file').replace(/[^\w .()-]/g, '').slice(0, 60) || 'file';
  const data = String(input.data ?? '');
  if (!data || data.length > MAX_ARTIFACT) return { ok: false, error: `empty or over ${Math.round(MAX_ARTIFACT / 1000)} KB` };
  if (kind === 'image') {
    if (!/^[A-Za-z0-9+/=]+$/.test(data)) return { ok: false, error: 'image data must be base64' };
  } else {
    const f = dlp(data);
    if (!f.clean) return { ok: false, error: `blocked by DLP (${f.findings.join(', ')})` };
  }
  if ((await db.collection('artifacts').find({}).toArray()).length >= MAX_ARTIFACTS) return { ok: false, error: 'file limit reached (50), delete some first' };
  const id = 'art-' + crypto.randomBytes(6).toString('hex');
  const sha = sha256(data);
  await db.collection('artifacts').insertOne({ _id: id, name, kind, mime, data, size: data.length, sha, source: input.source ?? 'upload', createdAt: new Date().toISOString() });
  // Success needs read-back: the stored bytes must come back identical, or nothing is reported as saved.
  const back = await db.collection('artifacts').findOne({ _id: id });
  if (!verifySavedArtifact(back, { data, sha })) {
    try { await db.collection('artifacts').deleteOne({ _id: id }); } catch { /* the failed copy must not linger */ }
    await audit(db, 'artifact_save_failed', id, `${kind} ${name} read-back mismatch`);
    return { ok: false, error: 'The file could not be confirmed saved: the stored copy did not read back identical. Nothing is reported as saved.' };
  }
  await audit(db, 'artifact_saved', id, `${kind} ${name} (${data.length} B, ${input.source ?? 'upload'}, sha ${sha.slice(0, 12)})`);
  return { ok: true, id, sha };
}

export async function listArtifacts(db: any): Promise<Doc[]> {
  return (await db.collection('artifacts').find({}).sort({ createdAt: -1 }).toArray()).map((a: Doc) => ({ id: a._id, name: a.name, kind: a.kind, mime: a.mime, size: a.size, source: a.source, createdAt: a.createdAt }));
}

export async function deleteArtifact(db: any, id: string): Promise<boolean> {
  const a: Doc | null = await db.collection('artifacts').findOne({ _id: id });
  if (!a) return false;
  await db.collection('artifacts').deleteOne({ _id: id });
  await audit(db, 'artifact_deleted', id, a.name);
  return true;
}
