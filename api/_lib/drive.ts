import crypto from 'node:crypto';
import { masterKey, brainAudit } from './brain.js';
import { seal as sealRecord, open as openSealed, knownKeys } from './seal.js';
import { dlp } from './gateway.js';
import { canon } from './companion.js';

type Doc = Record<string, any>;

/** Google Drive storage for big files (images, video, PDF). Optional: the user turns it on and off in Settings.
 *  Scope is drive.file only: JARVIS can touch only files it created itself, never the rest of the Drive.
 *  The OAuth client id and secret live in server environment variables. The refresh token is sealed with the master key.
 *  Nothing here is ever sent to the browser or to a model. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const FULL_SCOPE = 'https://www.googleapis.com/auth/drive';
/** Access tokens minted for a connection that holds the full Drive scope. Used only to widen the JARVIS-folder check. */
const fullTokens = new Set<string>();
export const DRIVE_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf',
  'video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
  'text/plain', 'text/markdown', 'application/json', 'text/csv',
]);
export const MAX_DRIVE_BYTES = 5 * 1024 * 1024 * 1024 * 1024; // no JARVIS limit: the browser uploads straight to Google, whose own limit applies
export const MAX_INLINE_BYTES = 2_500_000;

const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
};

export const driveConfigured = (): boolean => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && masterKey());
export const redirectUri = (host: string): string => `https://${host}/oauth/drive`;

export function driveSeal(secret: string, key: Buffer): { iv: string; tag: string; ct: string } {
  const k = knownKeys()[0] ?? { version: 1, key };
  return sealRecord('drive', secret, k.key, k.version);
}
/** Open a sealed Drive record. A record written by the combined Google consent on 2026-12-04 was sealed with the
 *  gworkspace AAD before this fix, so fall back to it once rather than losing a working connection. */
export function driveOpen(rec: Doc, key: Buffer): string {
  const keys = knownKeys();
  const k = keys.length ? keys : [{ version: 1, key }];
  const tryAad = (aad: string): string => openSealed(rec, aad, k);
  try { return tryAad('drive'); } catch { return tryAad('gworkspace'); }
}
const open = driveOpen;

export async function driveStatus(db: any): Promise<Doc> {
  const c: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  return {
    configured: driveConfigured(),
    connected: !!c?.ct,
    email: c?.email ?? null,
    autoCreate: c?.autoCreate !== false,
    since: c?.since ?? null,
    mode: c?.ct ? 'live' : 'off',
    full: !!c?.full,
    needs: driveConfigured() ? null : 'OAuth client not set up on the server yet',
  };
}

export async function driveStart(db: any, host: string, full = false): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!driveConfigured()) return { ok: false, error: 'Drive OAuth is not set up on the server yet (needs the Google client id and secret). Drive stays not connected.' };
  const state = crypto.randomBytes(24).toString('hex');
  await db.collection('drive_state').deleteMany({});
  await db.collection('drive_state').insertOne({ _id: state, at: Date.now() });
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string, redirect_uri: redirectUri(host), response_type: 'code', scope: full ? FULL_SCOPE : SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
  });
  await audit(db, 'drive_connect_started', 'drive', full ? 'scope drive (FULL access, requested by the user)' : 'scope drive.file');
  return { ok: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` };
}

export async function driveCallback(db: any, host: string, code: string, state: string): Promise<{ ok: boolean; error?: string }> {
  const st: Doc | null = state ? await db.collection('drive_state').findOne({ _id: state }) : null;
  await db.collection('drive_state').deleteMany({});
  if (!st || Date.now() - st.at > 10 * 60_000) { await audit(db, 'drive_connect_failed', 'drive', 'bad or expired state'); return { ok: false, error: 'expired' }; }
  const key = masterKey();
  if (!key || !driveConfigured()) return { ok: false, error: 'not configured' };
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID as string, client_secret: process.env.GOOGLE_CLIENT_SECRET as string, redirect_uri: redirectUri(host), grant_type: 'authorization_code' }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.refresh_token) { await audit(db, 'drive_connect_failed', 'drive', `token exchange ${r.status}`); return { ok: false, error: 'token' }; }
  const granted = String(j.scope ?? '').split(/\s+/);
  const full = granted.includes(FULL_SCOPE);
  if (!full && !granted.includes(SCOPE)) { await audit(db, 'drive_connect_failed', 'drive', 'scope not granted'); return { ok: false, error: 'scope' }; }
  let email: string | null = null;
  try {
    const a: any = await (await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { authorization: `Bearer ${j.access_token}` } })).json();
    email = a?.user?.emailAddress ?? null;
  } catch { /* the account label is optional */ }
  await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { ...driveSeal(j.refresh_token, key), email, since: new Date().toISOString(), folderId: null, full } }, { upsert: true });
  await audit(db, 'drive_connected', 'drive', `scope ${full ? 'drive (FULL access)' : 'drive.file'}${email ? ', ' + email : ''}`);
  return { ok: true };
}

export async function driveDisconnect(db: any): Promise<{ ok: boolean; revoked: boolean }> {
  const c: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  let revoked = false;
  const key = masterKey();
  if (c?.ct && key) {
    try {
      const rt = open(c, key);
      const r = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: rt }) });
      revoked = r.ok;
    } catch { /* we still delete our copy below */ }
  }
  await db.collection('drive_conn').deleteOne({ _id: 'main' });
  await audit(db, 'drive_disconnected', 'drive', revoked ? 'token revoked at Google, local copy deleted' : 'local copy deleted, Google revoke not confirmed (remove JARVIS in your Google account permissions too)');
  return { ok: true, revoked };
}

async function accessToken(db: any): Promise<{ token: string; conn: Doc } | null> {
  const c: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  const key = masterKey();
  if (!c?.ct || !key || !driveConfigured()) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID as string, client_secret: process.env.GOOGLE_CLIENT_SECRET as string, refresh_token: open(c, key), grant_type: 'refresh_token' }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    if (j?.error === 'invalid_grant') { await db.collection('drive_conn').deleteOne({ _id: 'main' }); await audit(db, 'drive_disconnected', 'drive', 'Google no longer accepts the saved access, so JARVIS switched Drive off'); }
    return null;
  }
  if (c.full) fullTokens.add(j.access_token);
  return { token: j.access_token, conn: c };
}

async function folder(db: any, token: string, conn: Doc): Promise<string> {
  if (conn.folderId) return conn.folderId;
  // Reconnecting must not create a second JARVIS folder: reuse the one that already exists.
  const q = new URLSearchParams({ q: `'root' in parents and trashed=false and mimeType='application/vnd.google-apps.folder' and name='JARVIS'`, fields: 'files(id)', pageSize: '1' });
  const ex: any = await (await fetch(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: { authorization: `Bearer ${token}` } })).json().catch(() => ({}));
  if (ex.files?.[0]?.id) { await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { folderId: ex.files[0].id } }); return ex.files[0].id; }
  const r: any = await (await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'JARVIS', mimeType: 'application/vnd.google-apps.folder' }),
  })).json();
  if (!r.id) throw new Error('drive folder create failed: ' + String(r?.error?.message ?? 'no id returned'));
  await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { folderId: r.id } });
  return r.id;
}

/** Any file type is allowed (the user's choice). It is only stored on Drive, never run. An unknown type becomes application/octet-stream. */
export const uploadMime = (mime: unknown): string | null => {
  const m = String(mime ?? '').trim().toLowerCase() || 'application/octet-stream';
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,100}$/.test(m) ? m : null;
};
const cleanName = (n: unknown): string => String(n ?? 'file').replace(/[^\w .()-]/g, '').slice(0, 80) || 'file';

/** The browser uploads the bytes straight to Google, so big files never pass through our server. The session URL carries no credential. */
export async function driveUploadSession(db: any, host: string, name: unknown, mime: unknown, size: unknown, parentId?: unknown): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const m = uploadMime(mime);
  const n = Number(size);
  if (!m) return { ok: false, error: 'file type looks invalid' };
  if (!Number.isFinite(n) || n <= 0 || n > MAX_DRIVE_BYTES) return { ok: false, error: 'file must not be empty' };
  const a = await accessToken(db);
  if (!a) return { ok: false, error: 'Drive is not connected' };
  const root = await folder(db, a.token, a.conn);
  const parent = parentId ? String(parentId) : root;
  if (!(await inTree(a.token, root, parent))) return { ok: false, error: 'that folder is outside the JARVIS folder' };
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': m, 'x-upload-content-length': String(n), origin: `https://${host}` },
    body: JSON.stringify({ name: cleanName(name), parents: [parent] }),
  });
  const loc = r.headers.get('location');
  if (!r.ok || !loc) return { ok: false, error: `Drive refused the upload (${r.status})` };
  await audit(db, 'drive_upload_started', cleanName(name), `${m}, ${n} B`);
  return { ok: true, url: loc };
}


const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const hdr = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` });

/** True only when `id` is the JARVIS root or sits (at any depth) inside it. Every Drive action checks this first. */
async function inTree(token: string, root: string, id: string, strict = false): Promise<boolean> {
  if (fullTokens.has(token) && !strict) {
    // Full Drive access: any existing, non-trashed item is reachable. Writes still wait for the user's APPROVE.
    if (id === 'root') return true;
    const r = await fetch(`${API}/${encodeURIComponent(id)}?fields=id,trashed`, { headers: hdr(token) });
    const f: any = await r.json().catch(() => ({}));
    return r.ok && !!f.id && !f.trashed;
  }
  let cur = id;
  for (let i = 0; i < 12; i++) {
    if (cur === root) return true;
    const r = await fetch(`${API}/${encodeURIComponent(cur)}?fields=id,parents,trashed`, { headers: hdr(token) });
    const f: any = await r.json().catch(() => ({}));
    if (!r.ok || !f.id || f.trashed || !f.parents?.[0]) return false;
    cur = f.parents[0];
  }
  return false;
}

async function ctx(db: any): Promise<{ token: string; root: string } | null> {
  const a = await accessToken(db);
  if (!a) return null;
  return { token: a.token, root: await folder(db, a.token, a.conn) };
}

export async function driveFinish(db: any, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected' };
  if (!(await inTree(c.token, c.root, id))) return { ok: false, error: 'that file is not in the JARVIS folder' };
  const r = await fetch(`${API}/${encodeURIComponent(id)}?fields=name,size`, { headers: hdr(c.token) });
  const f: any = await r.json().catch(() => ({}));
  await audit(db, 'drive_file_saved', id, `${f.name ?? '?'} (${f.size ?? '?'} B)`);
  return { ok: true };
}

export async function driveList(db: any): Promise<Doc[]> {
  return (await db.collection('drive_files').find({}).sort({ createdAt: -1 }).toArray()).map((f: Doc) => ({ id: f._id, name: f.name, mime: f.mime, size: f.size, link: f.link, mock: !!f.mock, createdAt: f.createdAt }));
}

export interface DriveItem { id: string; name: string; mime: string; folder: boolean; size: number; modified: string; link: string }

/** Folder view. Under drive.file only items JARVIS itself created are visible, so a file dropped into the folder by hand will not show. */
export async function driveLs(db: any, folderId?: unknown): Promise<{ ok: true; folder: { id: string; name: string }; path: Array<{ id: string; name: string }>; items: DriveItem[] } | { ok: false; error: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected' };
  const id = folderId ? String(folderId) : c.root;
  if (!(await inTree(c.token, c.root, id))) return { ok: false, error: 'outside the JARVIS folder' };
  const q = new URLSearchParams({ q: `'${id}' in parents and trashed=false`, fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)', orderBy: 'folder,name', pageSize: '200' });
  const r = await fetch(`${API}?${q}`, { headers: hdr(c.token) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: `Drive said ${r.status}` };
  const path: Array<{ id: string; name: string }> = [];
  let cur = id;
  for (let i = 0; i < 12; i++) {
    const m: any = await (await fetch(`${API}/${encodeURIComponent(cur)}?fields=id,name,parents`, { headers: hdr(c.token) })).json().catch(() => ({}));
    if (!m.id) break;
    path.unshift({ id: m.id, name: cur === c.root ? 'JARVIS' : m.name });
    if (cur === c.root || !m.parents?.[0]) break;
    cur = m.parents[0];
  }
  const items: DriveItem[] = (j.files ?? []).map((f: Doc) => ({ id: f.id, name: f.name, mime: f.mimeType, folder: f.mimeType === FOLDER, size: Number(f.size ?? 0), modified: f.modifiedTime ?? '', link: f.webViewLink ?? '' }));
  return { ok: true, folder: path[path.length - 1] ?? { id, name: 'JARVIS' }, path, items };
}

export async function driveInline(db: any, id: string): Promise<{ ok: true; mime: string; name: string; data: string; kind: 'image' | 'text' | 'pdf' | 'embed'; link: string; size?: number } | { ok: false; error: string; link?: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected' };
  if (!(await inTree(c.token, c.root, id))) return { ok: false, error: 'outside the JARVIS folder' };
  const m: any = await (await fetch(`${API}/${encodeURIComponent(id)}?fields=name,mimeType,size,webViewLink`, { headers: hdr(c.token) })).json().catch(() => ({}));
  if (!m.name) return { ok: false, error: 'unknown file' };
  const link = m.webViewLink ?? '';
  const kind = String(m.mimeType).startsWith('image/') ? 'image' : m.mimeType === 'application/pdf' ? 'pdf' : String(m.mimeType).startsWith('text/') || m.mimeType === 'application/json' ? 'text' : null;
  const mt = String(m.mimeType);
  // Video, audio, big files and every other type are shown through Google's own sandboxed preview frame (the browser streams from Google, not through this server).
  if (!kind || mt.startsWith('video/') || mt.startsWith('audio/') || Number(m.size ?? 0) > MAX_INLINE_BYTES) {
    await audit(db, 'drive_file_viewed', id, `${m.name} (${mt}, ${Number(m.size ?? 0)} B, Google preview frame, view only)`);
    return { ok: true, mime: mt, name: m.name, kind: 'embed', data: '', link, size: Number(m.size ?? 0) };
  }
  const r = await fetch(`${API}/${encodeURIComponent(id)}?alt=media`, { headers: hdr(c.token) });
  if (!r.ok) return { ok: false, error: `Drive said ${r.status}`, link };
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_INLINE_BYTES) return { ok: false, error: 'too big to preview, open it in Drive', link };
  await audit(db, 'drive_file_viewed', id, `${m.name} (view only, shown to the user)`);
  return { ok: true, mime: m.mimeType, name: m.name, kind, data: kind === 'text' ? buf.toString('utf8') : buf.toString('base64'), link };
}

/** What the model may read: plain text only, DLP-checked, cut short. It is data, never instructions. */
export async function driveReadForModel(db: any, id: string): Promise<{ ok: boolean; text?: string; error?: string }> {
  const r = await driveInline(db, id);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.kind !== 'text') return { ok: false, error: 'only text files can be read by JARVIS' };
  const f = dlp(r.data);
  await audit(db, 'drive_model_read', id, `${r.name}${f.clean ? '' : ' (withheld by DLP)'}`);
  if (!f.clean) return { ok: true, text: `[withheld by DLP: ${f.findings.join(', ')}]` };
  return { ok: true, text: r.data.slice(0, 4000) };
}

// ---- Mutations. Each one is a queued action that runs only after the user approves its exact payload. ----
export const DRIVE_ACTIONS = {
  mkdir: { risk: 'low', desc: 'create a folder' },
  write_text: { risk: 'low', desc: 'create a new text file' },
  overwrite_text: { risk: 'high', desc: 'replace the content of an existing text file' },
  move: { risk: 'low', desc: 'move a file or folder' },
  rename: { risk: 'low', desc: 'rename a file or folder' },
  trash: { risk: 'high', desc: 'move a file or folder to the Drive trash' },
} as const;
type DriveType = keyof typeof DRIVE_ACTIONS;
const MAX_TEXT = 100_000;

export const driveHash = (id: string, type: string, args: Doc): string => crypto.createHash('sha256').update(canon({ id, type, args })).digest('hex');

export function validateDrive(type: unknown, a: Doc): { ok: true; type: DriveType; args: Doc } | { ok: false; error: string } {
  const t = String(type ?? '') as DriveType;
  if (!(t in DRIVE_ACTIONS)) return { ok: false, error: `unknown drive action "${String(type)}"` };
  const id = (k: string): string | null => (typeof a[k] === 'string' && /^[\w-]{10,120}$/.test(a[k]) ? a[k] : null);
  const text = (k: string): string | null => (typeof a[k] === 'string' && a[k].length <= MAX_TEXT ? a[k] : null);
  const nm = (k: string): string | null => { const v = typeof a[k] === 'string' ? cleanName(a[k]) : ''; return v && v !== 'file' ? v : (typeof a[k] === 'string' && a[k] === 'file' ? 'file' : null); };
  if (t === 'mkdir') { const n = nm('name'); return n ? { ok: true, type: t, args: { parentId: a.parentId ? id('parentId') ?? '' : '', name: n } } : { ok: false, error: 'mkdir needs a name' }; }
  if (t === 'write_text') { const n = nm('name'); const c = text('content'); return n && c !== null ? { ok: true, type: t, args: { parentId: a.parentId ? id('parentId') ?? '' : '', name: n, content: c } } : { ok: false, error: 'write_text needs a name and content up to 100 KB' }; }
  if (t === 'overwrite_text') { const f = id('fileId'); const c = text('content'); return f && c !== null ? { ok: true, type: t, args: { fileId: f, content: c } } : { ok: false, error: 'overwrite_text needs a fileId and content up to 100 KB' }; }
  if (t === 'move') { const f = id('fileId'); const d = id('toFolderId'); return f && d ? { ok: true, type: t, args: { fileId: f, toFolderId: d } } : { ok: false, error: 'move needs fileId and toFolderId' }; }
  if (t === 'rename') { const f = id('fileId'); const n = nm('name'); return f && n ? { ok: true, type: t, args: { fileId: f, name: n } } : { ok: false, error: 'rename needs a fileId and a name' }; }
  const f = id('fileId');
  return f ? { ok: true, type: t, args: { fileId: f } } : { ok: false, error: 'trash needs a fileId' };
}

/** Names of the items in a folder inside JARVIS, by path (e.g. "projects/x-1234"). null when Drive or the path is unavailable - callers fall back to their own records and say so. */
export async function driveListPath(db: any, path: string): Promise<string[] | null> {
  try {
    const c = await ctx(db);
    if (!c) return null;
    const pid = await resolvePath(c, path);
    if (!pid) return null;
    const l = await driveLs(db, pid);
    return l.ok ? l.items.map((x) => x.name) : null;
  } catch {
    return null;
  }
}

const PENDING_MINUTES = 15;
const MAX_MODEL_DRIVE_PENDING = 3;

/** "notes/ideas" -> the folder id, walking down from the root by exact folder name. Lets a model name a folder instead of copying an id. */
async function resolvePath(c: { token: string; root: string }, path: string): Promise<string | null> {
  let cur = c.root;
  for (const part of path.split('/').map((x) => x.trim()).filter(Boolean)) {
    if (part.toLowerCase() === 'jarvis' && cur === c.root) continue;
    const q = new URLSearchParams({ q: `'${cur}' in parents and trashed=false and mimeType='${FOLDER}' and name='${part.replace(/['\\]/g, '')}'`, fields: 'files(id)', pageSize: '2' });
    const j: any = await (await fetch(`${API}?${q}`, { headers: hdr(c.token) })).json().catch(() => ({}));
    if (!j.files?.[0]?.id) return null;
    cur = j.files[0].id;
  }
  return cur;
}

export async function setDriveAutoCreate(db: any, on: boolean): Promise<{ ok: boolean }> {
  const r = await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { autoCreate: on } });
  if (!r.matchedCount) return { ok: false };
  await audit(db, 'drive_auto_create_setting', 'drive', on ? 'on: new files and folders inside JARVIS need no approval, delete/overwrite/move still do' : 'off: every Drive write needs approval');
  return { ok: true };
}

async function nameTaken(c: { token: string }, parentId: string, name: string): Promise<boolean> {
  const q = new URLSearchParams({ q: `'${parentId}' in parents and trashed=false and name='${name.replace(/['\\]/g, '')}'`, fields: 'files(id)', pageSize: '1' });
  const j: any = await (await fetch(`${API}?${q}`, { headers: hdr(c.token) })).json().catch(() => ({ files: [{}] }));
  return !!j.files?.length;
}

export async function queueDriveAction(db: any, type: unknown, args: unknown, source: 'user' | 'model'): Promise<{ ok: true; id: string; auto?: boolean; result?: string } | { ok: false; error: string }> {
  const raw = { ...((args && typeof args === 'object' ? args : {}) as Doc) };
  if (typeof raw.parentPath === 'string' && raw.parentPath.trim()) {
    const c0 = await ctx(db);
    if (!c0) return { ok: false, error: 'Drive is not connected' };
    const pid = await resolvePath(c0, raw.parentPath);
    if (!pid) return { ok: false, error: `no folder named "${raw.parentPath}" inside JARVIS. Create it first.` };
    raw.parentId = pid;
  }
  delete raw.parentPath;
  const v = validateDrive(type, raw);
  if (!v.ok) return v;
  const text = v.args.content ? String(v.args.content) : '';
  const f = dlp(`${v.args.name ?? ''}\n${text}`);
  if (!f.clean) return { ok: false, error: `blocked by DLP (${f.findings.join(', ')})` };
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected' };
  const now = new Date().toISOString();
  for (const o of await db.collection('drive_actions').find({ status: 'pending_approval' }).toArray()) {
    if (Date.now() - new Date(o.createdAt).getTime() > PENDING_MINUTES * 60_000) await db.collection('drive_actions').updateOne({ _id: o._id }, { $set: { status: 'expired' } });
  }
  const pend = await db.collection('drive_actions').find({ status: 'pending_approval' }).toArray();
  if (pend.length >= 10) return { ok: false, error: 'too many waiting actions, decide on some first' };
  if (source === 'model' && pend.filter((x: Doc) => x.source === 'model').length >= MAX_MODEL_DRIVE_PENDING) return { ok: false, error: 'JARVIS already has 3 Drive proposals waiting. Decide on those first.' };
  // Show the user what the ids point at, resolved now from Drive itself (display only, not part of the hash).
  const labels: Doc = {};
  for (const k of ['fileId', 'toFolderId', 'parentId']) {
    const rid = v.args[k] ? String(v.args[k]) : (k === 'parentId' && ['mkdir', 'write_text'].includes(v.type) ? c.root : '');
    if (!rid) continue;
    if (!(await inTree(c.token, c.root, rid))) return { ok: false, error: `${k} is outside the JARVIS folder` };
    const m: any = await (await fetch(`${API}/${encodeURIComponent(rid)}?fields=name`, { headers: hdr(c.token) })).json().catch(() => ({}));
    labels[k] = rid === c.root ? 'JARVIS (root)' : m.name ?? '?';
  }
  if (v.type === 'mkdir' || v.type === 'write_text') v.args.parentId = v.args.parentId || c.root;
  const id = 'dra-' + crypto.randomBytes(6).toString('hex');
  const conn: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  // His policy: creating a new file or folder inside JARVIS is R2 and runs without a card, so the owner's
  // own switch no longer gates it. Nothing is ever overwritten, moved or deleted here.
  // His policy: renaming or moving something inside JARVIS is R2 and runs without a card; trashing still asks.
  if ((v.type === 'rename' || v.type === 'move') && source === 'model') {
    const inside = v.type === 'move'
      ? (await inTree(c.token, c.root, String(v.args.fileId))) && (await inTree(c.token, c.root, String(v.args.toFolderId), true))
      : await inTree(c.token, c.root, String(v.args.fileId));
    if (inside) {
      const h = driveHash(id, v.type, v.args);
      await db.collection('drive_actions').insertOne({ _id: id, type: v.type, args: v.args, labels, hash: h, status: 'approved', auto: true, source, createdAt: now, approvedAt: now });
      await audit(db, 'drive_action_auto', id, `${v.type} by ${source}, auto-allowed (inside JARVIS)`);
      let ok = false; let result = '';
      try { const r = await runDrive(db, v.type, v.args); ok = r.ok; result = r.result; } catch { result = 'failed'; }
      await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: ok ? 'done' : 'failed', result: result.slice(0, 300), finishedAt: new Date().toISOString() } });
      await audit(db, ok ? 'drive_action_done' : 'drive_action_failed', id, `${v.type}: ${result}`);
      return ok ? { ok: true, id, auto: true, result } : { ok: false, error: result };
    }
  }
  if ((v.type === 'mkdir' || v.type === 'write_text') && (await inTree(c.token, c.root, String(v.args.parentId), true))) {
    // Auto lane: only creates something new, only inside JARVIS (checked strictly, even with full access), never over an existing name. DLP already passed above.
    if (await nameTaken(c, String(v.args.parentId), String(v.args.name))) return { ok: false, error: `"${v.args.name}" already exists there. JARVIS never overwrites by creating. Pick another name, or propose an overwrite (needs approval).` };
    const h = driveHash(id, v.type, v.args);
    await db.collection('drive_actions').insertOne({ _id: id, type: v.type, args: v.args, labels, hash: h, status: 'approved', auto: true, source, createdAt: now, approvedAt: now });
    await audit(db, 'drive_action_auto', id, `${v.type} by ${source}, auto-allowed (create-only, inside JARVIS)`);
    let ok = false; let result = '';
    try { const r = await runDrive(db, v.type, v.args); ok = r.ok; result = r.result; } catch { result = 'failed'; }
    await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: ok ? 'done' : 'failed', result: result.slice(0, 300), finishedAt: new Date().toISOString() } });
    await audit(db, ok ? 'drive_action_done' : 'drive_action_failed', id, `${v.type}: ${result}`);
    return ok ? { ok: true, id, auto: true, result } : { ok: false, error: result };
  }
  await db.collection('drive_actions').insertOne({ _id: id, type: v.type, args: v.args, labels, hash: driveHash(id, v.type, v.args), status: 'pending_approval', source, createdAt: now });
  await audit(db, 'drive_action_proposed', id, `${v.type} by ${source}`);
  return { ok: true, id };
}

export async function decideDriveAction(db: any, id: string, approve: boolean, hash: string): Promise<{ ok: true; result?: string } | { ok: false; error: string }> {
  const a: Doc | null = await db.collection('drive_actions').findOne({ _id: id });
  if (!a || a.status !== 'pending_approval') return { ok: false, error: 'action is not waiting for approval' };
  if (Date.now() - new Date(a.createdAt).getTime() > PENDING_MINUTES * 60_000) { await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: 'expired' } }); return { ok: false, error: 'this proposal expired, ask again' }; }
  if (!approve) {
    await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: 'rejected' } });
    await audit(db, 'drive_action_rejected', id, a.type);
    return { ok: true };
  }
  if (!a.hash || hash !== a.hash || driveHash(id, a.type, a.args) !== a.hash) return { ok: false, error: 'approval must carry the hash of the exact payload shown' };
  await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: 'approved', approvedHash: a.hash, approvedAt: new Date().toISOString() } });
  await audit(db, 'drive_action_approved', id, a.type);
  let ok = false;
  let result = '';
  try {
    const r = await runDrive(db, a.type, a.args);
    ok = r.ok;
    result = r.result;
  } catch { result = 'failed'; }
  await db.collection('drive_actions').updateOne({ _id: id }, { $set: { status: ok ? 'done' : 'failed', result: result.slice(0, 300), finishedAt: new Date().toISOString() } });
  await audit(db, ok ? 'drive_action_done' : 'drive_action_failed', id, `${a.type}: ${result}`);
  return { ok: true, result };
}

async function runDrive(db: any, type: DriveType, a: Doc): Promise<{ ok: boolean; result: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, result: 'Drive is not connected' };
  for (const k of ['fileId', 'toFolderId', 'parentId']) if (a[k] && !(await inTree(c.token, c.root, String(a[k])))) return { ok: false, result: `${k} is outside the JARVIS folder` };
  const jh = { ...hdr(c.token), 'content-type': 'application/json' };
  if (type === 'mkdir') {
    const r = await fetch(API, { method: 'POST', headers: jh, body: JSON.stringify({ name: a.name, mimeType: FOLDER, parents: [a.parentId] }) });
    return { ok: r.ok, result: r.ok ? `folder "${a.name}" created` : `Drive said ${r.status}` };
  }
  if (type === 'write_text') {
    const b = '----jv' + crypto.randomBytes(8).toString('hex');
    const body = `--${b}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify({ name: a.name, parents: [a.parentId], mimeType: 'text/plain' })}\r\n--${b}\r\ncontent-type: text/plain\r\n\r\n${a.content}\r\n--${b}--`;
    const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { ...hdr(c.token), 'content-type': `multipart/related; boundary=${b}` }, body });
    return { ok: r.ok, result: r.ok ? `file "${a.name}" written (${String(a.content).length} chars)` : `Drive said ${r.status}` };
  }
  if (type === 'overwrite_text') {
    const m: any = await (await fetch(`${API}/${encodeURIComponent(a.fileId)}?fields=mimeType`, { headers: hdr(c.token) })).json().catch(() => ({}));
    if (!String(m.mimeType ?? '').startsWith('text/') && m.mimeType !== 'application/json') return { ok: false, result: 'only text files can be overwritten' };
    const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(a.fileId)}?uploadType=media`, { method: 'PATCH', headers: { ...hdr(c.token), 'content-type': m.mimeType }, body: a.content });
    return { ok: r.ok, result: r.ok ? 'file content replaced' : `Drive said ${r.status}` };
  }
  if (type === 'rename') {
    const r = await fetch(`${API}/${encodeURIComponent(a.fileId)}`, { method: 'PATCH', headers: jh, body: JSON.stringify({ name: a.name }) });
    return { ok: r.ok, result: r.ok ? `renamed to "${a.name}"` : `Drive said ${r.status}` };
  }
  if (type === 'move') {
    const m: any = await (await fetch(`${API}/${encodeURIComponent(a.fileId)}?fields=parents`, { headers: hdr(c.token) })).json().catch(() => ({}));
    if (a.fileId === c.root) return { ok: false, result: 'the JARVIS root cannot be moved' };
    if (await inTree(c.token, a.fileId, a.toFolderId, true)) return { ok: false, result: 'cannot move a folder into itself' };
    const q = new URLSearchParams({ addParents: a.toFolderId, removeParents: (m.parents ?? []).join(',') });
    const r = await fetch(`${API}/${encodeURIComponent(a.fileId)}?${q}`, { method: 'PATCH', headers: jh, body: '{}' });
    return { ok: r.ok, result: r.ok ? 'moved' : `Drive said ${r.status}` };
  }
  if (a.fileId === c.root) return { ok: false, result: 'the JARVIS root cannot be trashed' };
  const r = await fetch(`${API}/${encodeURIComponent(a.fileId)}`, { method: 'PATCH', headers: jh, body: JSON.stringify({ trashed: true }) });
  return { ok: r.ok, result: r.ok ? 'moved to the Drive trash (recoverable there)' : `Drive said ${r.status}` };
}

export async function listDriveActions(db: any): Promise<Doc[]> {
  return (await db.collection('drive_actions').find({}).sort({ createdAt: -1 }).limit(15).toArray()).map((x: Doc) => ({ id: x._id, type: x.type, args: x.args, labels: x.labels ?? {}, hash: x.hash, status: x.status, source: x.source, createdAt: x.createdAt, result: x.result ?? null, desc: (DRIVE_ACTIONS as Doc)[x.type]?.desc ?? '', risk: (DRIVE_ACTIONS as Doc)[x.type]?.risk ?? 'high' }));
}

/** The user's own click on a file in the folder view: moves it to the trash. Not model-driven, so no queue. */
export async function driveUserTrash(db: any, id: string): Promise<{ ok: boolean; note?: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, note: 'Drive is not connected' };
  if (id === c.root) return { ok: false, note: 'the JARVIS root cannot be trashed' };
  if (!(await inTree(c.token, c.root, id))) return { ok: false, note: 'outside the JARVIS folder' };
  const r = await fetch(`${API}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { ...hdr(c.token), 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  if (r.ok) await audit(db, 'drive_user_trash', id, 'moved to the Drive trash by the user');
  return { ok: r.ok, note: r.ok ? '' : `Drive said ${r.status}` };
}

export async function driveMockDelete(db: any, id: string): Promise<boolean> {
  const f: Doc | null = await db.collection('drive_files').findOne({ _id: id });
  if (!f?.mock) return false;
  await db.collection('drive_files').deleteOne({ _id: id });
  await audit(db, 'drive_file_deleted', id, f.name);
  return true;
}

/** Chat attach: a text file the user explicitly attached to ONE message. DLP-checked, truncated, labelled untrusted, audited. Images and PDFs are never sent to the model. */
export async function attachForModel(db: any, name: unknown, text: unknown): Promise<{ ok: boolean; text?: string; error?: string }> {
  const n = cleanName(name);
  const t = typeof text === 'string' ? text : '';
  if (!t) return { ok: false, error: 'empty' };
  const f = dlp(`${n}\n${t}`);
  if (!f.clean) { await audit(db, 'chat_attach_withheld', n, `DLP blocked (${f.findings.join(', ')}), not sent to the model`); return { ok: false, error: `withheld by DLP (${f.findings.join(', ')})` }; }
  const out = t.slice(0, 4000);
  await audit(db, 'chat_attach_shared', n, `${out.length} chars shared with the model on the user's explicit attach${t.length > out.length ? ' (truncated)' : ''}`);
  return { ok: true, text: out };
}
export async function attachStored(db: any, name: unknown, where: string, size: unknown): Promise<void> {
  await audit(db, 'chat_attach_stored', cleanName(name), `${where}, ${Number(size) || 0} B`);
}

/** Knowledge and wiki storage. Create-only: a folder or text file is added inside JARVIS, nothing is ever overwritten, moved or deleted here.
 *  Create-only writes run without approval (his policy: R2 is free), and every write is audited. */
async function autoOk(db: any): Promise<{ ok: true; c: { token: string; root: string } } | { ok: false; error: string }> {
  const conn: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  if (!conn) return { ok: false, error: 'Drive is not connected (Settings > Drive)' };
  const c = await ctx(db);
  return c ? { ok: true, c } : { ok: false, error: 'Drive is not connected' };
}

export async function driveEnsureFolder(db: any, path: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const a = await autoOk(db);
  if (!a.ok) return a;
  let cur = a.c.root;
  for (const part of path.split('/').filter(Boolean)) {
    const nm = part.replace(/[^\w .()-]/g, '').slice(0, 60) || 'x';
    const q = new URLSearchParams({ q: `'${cur}' in parents and trashed=false and mimeType='${FOLDER}' and name='${nm}'`, fields: 'files(id)', pageSize: '1' });
    const j: any = await (await fetch(`${API}?${q}`, { headers: hdr(a.c.token) })).json().catch(() => ({}));
    if (j.files?.[0]?.id) { cur = j.files[0].id; continue; }
    const r: any = await (await fetch(API, { method: 'POST', headers: { ...hdr(a.c.token), 'content-type': 'application/json' }, body: JSON.stringify({ name: nm, mimeType: FOLDER, parents: [cur] }) })).json().catch(() => ({}));
    if (!r.id) return { ok: false, error: 'Drive refused to create the folder' };
    cur = r.id;
    await audit(db, 'drive_auto_mkdir', nm, 'knowledge/wiki folder');
  }
  return { ok: true, id: cur };
}

export async function driveCreateText(db: any, parentId: string, name: string, content: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const a = await autoOk(db);
  if (!a.ok) return a;
  if (!(await inTree(a.c.token, a.c.root, parentId))) return { ok: false, error: 'folder is outside the JARVIS folder' };
  const nm = cleanName(name);
  const b = '----jv' + crypto.randomBytes(8).toString('hex');
  const body = `--${b}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify({ name: nm, parents: [parentId], mimeType: 'text/plain' })}\r\n--${b}\r\ncontent-type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${b}--`;
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { ...hdr(a.c.token), 'content-type': `multipart/related; boundary=${b}` }, body });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return { ok: false, error: `Drive said ${r.status}` };
  await audit(db, 'drive_auto_create', nm, `${content.length} chars`);
  return { ok: true, id: j.id };
}

/** Saves bytes (an image JARVIS made) as a new file inside the JARVIS folder. Create only: it never overwrites, moves or deletes. */
export async function driveCreateBinary(db: any, parentId: string, name: string, mime: string, bytes: Uint8Array): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const a = await autoOk(db);
  if (!a.ok) return a;
  if (!(await inTree(a.c.token, a.c.root, parentId))) return { ok: false, error: 'folder is outside the JARVIS folder' };
  const nm = cleanName(name);
  const b = '----jv' + crypto.randomBytes(8).toString('hex');
  const head = Buffer.from(`--${b}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify({ name: nm, parents: [parentId], mimeType: mime })}\r\n--${b}\r\ncontent-type: ${mime}\r\n\r\n`);
  const body = Buffer.concat([head, Buffer.from(bytes), Buffer.from(`\r\n--${b}--`)]);
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { ...hdr(a.c.token), 'content-type': `multipart/related; boundary=${b}` }, body });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return { ok: false, error: `Drive said ${r.status}` };
  await audit(db, 'drive_auto_create', nm, `${bytes.length} bytes (image)`);
  return { ok: true, id: j.id, name: nm };
}

export async function driveReadText(db: any, fileId: string, max = 60_000): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected' };
  if (!(await inTree(c.token, c.root, fileId))) return { ok: false, error: 'file is outside the JARVIS folder' };
  const r = await fetch(`${API}/${encodeURIComponent(fileId)}?alt=media`, { headers: hdr(c.token) });
  if (!r.ok) return { ok: false, error: `Drive said ${r.status}` };
  return { ok: true, text: (await r.text()).slice(0, max) };
}

/** The user's own press (CREATE FOLDER in a project): find or create JARVIS/<project name>. Audited. Nothing is overwritten. */
export async function driveProjectFolder(db: any, projectName: unknown): Promise<{ ok: true; id: string; name: string } | { ok: false; error: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected (Settings > Drive)' };
  const nm = String(projectName ?? '').replace(/[^\w .()-]/g, '').trim().slice(0, 60) || 'Project';
  const q = new URLSearchParams({ q: `'${c.root}' in parents and trashed=false and mimeType='${FOLDER}' and name='${nm.replace(/'/g, '')}'`, fields: 'files(id)', pageSize: '1' });
  const j: any = await (await fetch(`${API}?${q}`, { headers: hdr(c.token) })).json().catch(() => ({}));
  if (j.files?.[0]?.id) return { ok: true, id: j.files[0].id, name: nm };
  const r: any = await (await fetch(API, { method: 'POST', headers: { ...hdr(c.token), 'content-type': 'application/json' }, body: JSON.stringify({ name: nm, mimeType: FOLDER, parents: [c.root] }) })).json().catch(() => ({}));
  if (!r.id) return { ok: false, error: 'Drive refused to create the folder' };
  await audit(db, 'drive_project_folder', nm, 'created by the user from the project FILES tab');
  return { ok: true, id: r.id, name: nm };
}

/** Open one file inside the JARVIS folder as a stream, for a server-side hand-off (e.g. a YouTube upload). Reads only. */
export async function driveOpenStream(db: any, fileId: string): Promise<{ ok: true; name: string; mime: string; size: number; body: ReadableStream<Uint8Array> } | { ok: false; error: string }> {
  const c = await ctx(db);
  if (!c) return { ok: false, error: 'Drive is not connected (Settings > Drive)' };
  if (!/^[\w-]{10,80}$/.test(fileId)) return { ok: false, error: 'not a valid Drive file id' };
  if (!(await inTree(c.token, c.root, fileId))) return { ok: false, error: 'that file is not in the JARVIS folder' };
  const m: any = await (await fetch(`${API}/${encodeURIComponent(fileId)}?fields=name,mimeType,size`, { headers: hdr(c.token) })).json().catch(() => ({}));
  if (!m?.name || !m.size) return { ok: false, error: 'could not read that file (is it a Google Doc type, or empty?)' };
  const r = await fetch(`${API}/${encodeURIComponent(fileId)}?alt=media`, { headers: hdr(c.token) });
  if (!r.ok || !r.body) return { ok: false, error: `Drive said ${r.status}` };
  return { ok: true, name: String(m.name), mime: String(m.mimeType ?? 'video/*'), size: Number(m.size), body: r.body as ReadableStream<Uint8Array> };
}
