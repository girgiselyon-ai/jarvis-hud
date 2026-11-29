import crypto from 'node:crypto';
import { masterKey } from './brain.js';

type Doc = Record<string, any>;

/** Google Drive storage for big files (images, video, PDF). Optional: the user turns it on and off in Settings.
 *  Scope is drive.file only: JARVIS can touch only files it created itself, never the rest of the Drive.
 *  The OAuth client id and secret live in server environment variables. The refresh token is sealed with the master key.
 *  Nothing here is ever sent to the browser or to a model. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf',
  'video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4',
  'text/plain', 'text/markdown', 'application/json', 'text/csv',
]);
export const MAX_DRIVE_BYTES = 200 * 1024 * 1024;
export const MAX_INLINE_BYTES = 2_500_000;
const MAX_INDEX = 200;

const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
};

export const driveConfigured = (): boolean => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && masterKey());
export const redirectUri = (host: string): string => `https://${host}/oauth/drive`;

function seal(secret: string, key: Buffer): { iv: string; tag: string; ct: string } {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('drive'));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function open(rec: Doc, key: Buffer): string {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
  d.setAAD(Buffer.from('drive'));
  d.setAuthTag(Buffer.from(rec.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(rec.ct, 'base64')), d.final()]).toString('utf8');
}

export async function driveStatus(db: any): Promise<Doc> {
  const c: Doc | null = await db.collection('drive_conn').findOne({ _id: 'main' });
  return {
    configured: driveConfigured(),
    connected: !!c?.ct,
    email: c?.email ?? null,
    since: c?.since ?? null,
    mode: c?.ct ? 'live' : 'mock',
    needs: driveConfigured() ? null : 'OAuth client not set up on the server yet',
  };
}

export async function driveStart(db: any, host: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!driveConfigured()) return { ok: false, error: 'Drive OAuth is not set up on the server yet (needs the Google client id and secret). Staying in MOCK mode.' };
  const state = crypto.randomBytes(24).toString('hex');
  await db.collection('drive_state').deleteMany({});
  await db.collection('drive_state').insertOne({ _id: state, at: Date.now() });
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string, redirect_uri: redirectUri(host), response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
  });
  await audit(db, 'drive_connect_started', 'drive', 'scope drive.file');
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
  if (!String(j.scope ?? '').includes('drive.file')) { await audit(db, 'drive_connect_failed', 'drive', 'scope not granted'); return { ok: false, error: 'scope' }; }
  let email: string | null = null;
  try {
    const a: any = await (await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { authorization: `Bearer ${j.access_token}` } })).json();
    email = a?.user?.emailAddress ?? null;
  } catch { /* the account label is optional */ }
  await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { ...seal(j.refresh_token, key), email, since: new Date().toISOString(), folderId: null } }, { upsert: true });
  await audit(db, 'drive_connected', 'drive', `scope drive.file${email ? ', ' + email : ''}`);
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
  return { token: j.access_token, conn: c };
}

async function folder(db: any, token: string, conn: Doc): Promise<string> {
  if (conn.folderId) return conn.folderId;
  const r: any = await (await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'JARVIS', mimeType: 'application/vnd.google-apps.folder' }),
  })).json();
  if (!r.id) throw new Error('folder');
  await db.collection('drive_conn').updateOne({ _id: 'main' }, { $set: { folderId: r.id } });
  return r.id;
}

const cleanName = (n: unknown): string => String(n ?? 'file').replace(/[^\w .()-]/g, '').slice(0, 80) || 'file';

/** The browser uploads the bytes straight to Google, so big files never pass through our server. The session URL carries no credential. */
export async function driveUploadSession(db: any, host: string, name: unknown, mime: unknown, size: unknown): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const m = String(mime ?? '');
  const n = Number(size);
  if (!DRIVE_MIMES.has(m)) return { ok: false, error: 'type not supported for Drive (images, PDF, mp4/webm/mov video, mp3/wav/ogg audio, text)' };
  if (!Number.isFinite(n) || n <= 0 || n > MAX_DRIVE_BYTES) return { ok: false, error: 'file must be between 1 byte and 200 MB' };
  if ((await db.collection('drive_files').countDocuments({})) >= MAX_INDEX) return { ok: false, error: 'file limit reached (200), delete some first' };
  const a = await accessToken(db);
  if (!a) return { ok: false, error: 'Drive is not connected' };
  const parent = await folder(db, a.token, a.conn);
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

export async function driveFinish(db: any, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const a = await accessToken(db);
  if (!a) return { ok: false, error: 'Drive is not connected' };
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,webViewLink,parents`, { headers: { authorization: `Bearer ${a.token}` } });
  const f: any = await r.json().catch(() => ({}));
  if (!r.ok || !f.id) return { ok: false, error: 'could not confirm the upload' };
  if (!a.conn.folderId || !(f.parents ?? []).includes(a.conn.folderId)) return { ok: false, error: 'that file is not in the JARVIS folder' };
  await db.collection('drive_files').updateOne({ _id: f.id }, { $set: { name: f.name, mime: f.mimeType, size: Number(f.size ?? 0), link: f.webViewLink ?? '', mock: false, createdAt: new Date().toISOString() } }, { upsert: true });
  await audit(db, 'drive_file_saved', f.id, `${f.name} (${f.size ?? '?'} B)`);
  return { ok: true };
}

/** Not connected: the entry is a labelled placeholder. No bytes are kept anywhere, so nothing is faked as stored. */
export async function driveMockSave(db: any, name: unknown, mime: unknown, size: unknown): Promise<{ ok: boolean; error?: string }> {
  const m = String(mime ?? '');
  if (!DRIVE_MIMES.has(m)) return { ok: false, error: 'type not supported' };
  if ((await db.collection('drive_files').countDocuments({})) >= MAX_INDEX) return { ok: false, error: 'file limit reached' };
  const id = 'mock-' + crypto.randomBytes(6).toString('hex');
  await db.collection('drive_files').insertOne({ _id: id, name: cleanName(name), mime: m, size: Math.max(0, Number(size) || 0), link: '', mock: true, createdAt: new Date().toISOString() });
  await audit(db, 'drive_mock_file', id, `MOCK placeholder, not stored anywhere: ${cleanName(name)}`);
  return { ok: true };
}

export async function driveList(db: any): Promise<Doc[]> {
  return (await db.collection('drive_files').find({}).sort({ createdAt: -1 }).toArray()).map((f: Doc) => ({ id: f._id, name: f.name, mime: f.mime, size: f.size, link: f.link, mock: !!f.mock, createdAt: f.createdAt }));
}

export async function driveInline(db: any, id: string): Promise<{ ok: true; mime: string; name: string; data: string; kind: 'image' | 'text' | 'pdf' } | { ok: false; error: string }> {
  const f: Doc | null = await db.collection('drive_files').findOne({ _id: id });
  if (!f) return { ok: false, error: 'unknown file' };
  if (f.mock) return { ok: false, error: 'MOCK entry: nothing was stored, connect Drive to keep real files' };
  const kind = f.mime.startsWith('image/') ? 'image' : f.mime === 'application/pdf' ? 'pdf' : f.mime.startsWith('text/') || f.mime === 'application/json' ? 'text' : null;
  if (!kind || f.size > MAX_INLINE_BYTES) return { ok: false, error: 'too big or not previewable here, open it in Drive' };
  const a = await accessToken(db);
  if (!a) return { ok: false, error: 'Drive is not connected' };
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${a.token}` } });
  if (!r.ok) return { ok: false, error: `Drive said ${r.status}` };
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_INLINE_BYTES) return { ok: false, error: 'too big to preview, open it in Drive' };
  return { ok: true, mime: f.mime, name: f.name, kind, data: kind === 'text' ? buf.toString('utf8') : buf.toString('base64') };
}

export async function driveDelete(db: any, id: string): Promise<{ ok: boolean; note?: string }> {
  const f: Doc | null = await db.collection('drive_files').findOne({ _id: id });
  if (!f) return { ok: false };
  let note = '';
  if (!f.mock) {
    const a = await accessToken(db);
    if (a) {
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${a.token}` } });
      if (!r.ok && r.status !== 404) return { ok: false, note: `Drive refused (${r.status})` };
    } else note = 'Drive is disconnected, so only the entry was removed. The file stays in your Drive.';
  }
  await db.collection('drive_files').deleteOne({ _id: id });
  await audit(db, 'drive_file_deleted', id, f.name);
  return { ok: true, note };
}
