import crypto from 'node:crypto';
import { masterKey } from './brain.js';
import { dlp } from './gateway.js';
import { canon } from './companion.js';

type Doc = Record<string, any>;

/** Gmail + Calendar over ONE OAuth connection that is separate from Drive on purpose:
 *  Drive keeps its own token and its drive.file scope, so this flow can never widen or break it.
 *  Exactly the four scopes the owner approved, nothing else:
 *    gmail.readonly (read mail), gmail.send (send only),
 *    gmail.modify (move to trash ONLY - permanent delete is never called),
 *    calendar.events.owned (events on calendars the user owns).
 *  Every single operation - read included - is a queued action that runs only after the user
 *  approves its exact payload hash inside JARVIS. Approvals expire after 15 minutes.
 *  The refresh token is sealed with the master key. Tokens and message content are never
 *  sent to the browser beyond the approved, shown-back result, and never to a model. */
export const GW_SCOPES = Object.freeze([
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/calendar.events.owned',
] as const);

const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  try {
    await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
  } catch {
    /* audit must never break a request */
  }
};

export const gwConfigured = (): boolean => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && masterKey());
export const gwRedirectUri = (host: string): string => `https://${host}/oauth/workspace`;

function seal(secret: string, key: Buffer): { iv: string; tag: string; ct: string } {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('gworkspace'));
  const ct = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function open(rec: Doc, key: Buffer): string {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
  d.setAAD(Buffer.from('gworkspace'));
  d.setAuthTag(Buffer.from(rec.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(rec.ct, 'base64')), d.final()]).toString('utf8');
}

export async function gwStatus(db: any): Promise<Doc> {
  const c: Doc | null = await db.collection('gw_conn').findOne({ _id: 'main' });
  return {
    configured: gwConfigured(),
    connected: !!c?.ct,
    email: c?.email ?? null,
    since: c?.since ?? null,
    scopes: c?.scopes ?? null,
    mode: c?.ct ? 'live' : 'mock',
    needs: gwConfigured() ? null : 'OAuth client not set up on the server yet',
  };
}

export async function gwStart(db: any, host: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!gwConfigured()) return { ok: false, error: 'Gmail/Calendar OAuth is not set up on the server yet (needs the Google client id and secret). Staying in MOCK mode.' };
  const state = crypto.randomBytes(24).toString('hex');
  await db.collection('gw_state').deleteMany({});
  await db.collection('gw_state').insertOne({ _id: state, at: Date.now() });
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string, redirect_uri: gwRedirectUri(host), response_type: 'code', scope: GW_SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
  });
  await audit(db, 'gw_connect_started', 'gworkspace', 'scopes gmail.readonly gmail.send gmail.modify calendar.events.owned');
  return { ok: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` };
}

export async function gwCallback(db: any, host: string, code: string, state: string): Promise<{ ok: boolean; error?: string }> {
  const st: Doc | null = state ? await db.collection('gw_state').findOne({ _id: state }) : null;
  await db.collection('gw_state').deleteMany({});
  if (!st || Date.now() - st.at > 10 * 60_000) { await audit(db, 'gw_connect_failed', 'gworkspace', 'bad or expired state'); return { ok: false, error: 'expired' }; }
  const key = masterKey();
  if (!key || !gwConfigured()) return { ok: false, error: 'not configured' };
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID as string, client_secret: process.env.GOOGLE_CLIENT_SECRET as string, redirect_uri: gwRedirectUri(host), grant_type: 'authorization_code' }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.refresh_token) { await audit(db, 'gw_connect_failed', 'gworkspace', `token exchange ${r.status}`); return { ok: false, error: 'token' }; }
  const granted = new Set(String(j.scope ?? '').split(/\s+/).filter(Boolean));
  // Every approved scope must be present, and Google must not have granted anything beyond the approved four.
  if (!GW_SCOPES.every((s) => granted.has(s))) { await audit(db, 'gw_connect_failed', 'gworkspace', 'an approved scope was not granted'); return { ok: false, error: 'scope' }; }
  const extra = [...granted].filter((s) => !(GW_SCOPES as readonly string[]).includes(s));
  if (extra.length) { await audit(db, 'gw_connect_failed', 'gworkspace', `unexpected extra scope granted (${extra.length}), refused`); return { ok: false, error: 'scope' }; }
  let email: string | null = null;
  try {
    const a: any = await (await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress', { headers: { authorization: `Bearer ${j.access_token}` } })).json();
    email = typeof a?.emailAddress === 'string' ? a.emailAddress.slice(0, 120) : null;
  } catch { /* the account label is optional */ }
  await db.collection('gw_conn').updateOne({ _id: 'main' }, { $set: { ...seal(j.refresh_token, key), email, scopes: GW_SCOPES.join(' '), since: new Date().toISOString() } }, { upsert: true });
  await audit(db, 'gw_connected', 'gworkspace', `four approved scopes${email ? ', ' + email : ''}`);
  return { ok: true };
}

export async function gwDisconnect(db: any): Promise<{ ok: boolean; revoked: boolean }> {
  const c: Doc | null = await db.collection('gw_conn').findOne({ _id: 'main' });
  let revoked = false;
  const key = masterKey();
  if (c?.ct && key) {
    try {
      const rt = open(c, key);
      const r = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: rt }) });
      revoked = r.ok;
    } catch { /* we still delete our copy below */ }
  }
  await db.collection('gw_conn').deleteOne({ _id: 'main' });
  await audit(db, 'gw_disconnected', 'gworkspace', revoked ? 'token revoked at Google, local copy deleted' : 'local copy deleted, Google revoke not confirmed (remove JARVIS in your Google account permissions too)');
  return { ok: true, revoked };
}

async function accessToken(db: any): Promise<string | null> {
  const c: Doc | null = await db.collection('gw_conn').findOne({ _id: 'main' });
  const key = masterKey();
  if (!c?.ct || !key || !gwConfigured()) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID as string, client_secret: process.env.GOOGLE_CLIENT_SECRET as string, refresh_token: open(c, key), grant_type: 'refresh_token' }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    if (j?.error === 'invalid_grant') { await db.collection('gw_conn').deleteOne({ _id: 'main' }); await audit(db, 'gw_disconnected', 'gworkspace', 'Google no longer accepts the saved access (a Testing-mode grant expires after 7 days), so JARVIS switched Gmail/Calendar off'); }
    return null;
  }
  return j.access_token;
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CAL = 'https://www.googleapis.com/calendar/v3';
const hdr = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` });
const jhdr = (t: string): Record<string, string> => ({ ...hdr(t), 'content-type': 'application/json' });

// ---- Gmail reading helpers (server-side only, results go to the approved action record) ----
const b64url = (s: string): string => Buffer.from(s, 'utf8').toString('base64url');
const unb64url = (s: string): string => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const headerOf = (msg: Doc, name: string): string => (msg?.payload?.headers ?? []).find((h: Doc) => String(h?.name ?? '').toLowerCase() === name)?.value ?? '';

function textParts(p: Doc, out: string[]): void {
  if (!p || typeof p !== 'object') return;
  if (p.mimeType === 'text/plain' && typeof p.body?.data === 'string') out.push(unb64url(p.body.data));
  for (const sub of p.parts ?? []) textParts(sub, out);
}

const MAX_RESULT_CHARS = 20_000;

interface MsgMeta { id: string; from: string; to: string; subject: string; date: string }
async function gmailMeta(token: string, id: string): Promise<MsgMeta | null> {
  const q = 'format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date';
  const r = await fetch(`${GMAIL}/messages/${encodeURIComponent(id)}?${q}`, { headers: hdr(token) });
  const m: any = await r.json().catch(() => ({}));
  if (!r.ok || !m.id) return null;
  return { id: m.id, from: String(headerOf(m, 'from')).slice(0, 200), to: String(headerOf(m, 'to')).slice(0, 200), subject: String(headerOf(m, 'subject')).slice(0, 200), date: String(headerOf(m, 'date')).slice(0, 80) };
}

async function calEvent(token: string, id: string): Promise<Doc | null> {
  const r = await fetch(`${CAL}/calendars/primary/events/${encodeURIComponent(id)}?fields=id,summary,start,end,location`, { headers: hdr(token) });
  const e: any = await r.json().catch(() => ({}));
  if (!r.ok || !e.id) return null;
  return { id: e.id, summary: String(e.summary ?? '').slice(0, 200), start: e.start?.dateTime ?? e.start?.date ?? '', end: e.end?.dateTime ?? e.end?.date ?? '' };
}

// ---- Queued actions. EVERY Gmail/Calendar operation, reads included, needs the user's
// ---- approval of its exact payload hash. There is no permanent-delete action at all. ----
export const GW_ACTIONS = {
  gmail_list: { risk: 'low', desc: 'list matching emails (sender, subject, date, snippet)' },
  gmail_read: { risk: 'low', desc: 'read one specific email' },
  gmail_send: { risk: 'high', desc: 'send an email from your address' },
  gmail_trash: { risk: 'high', desc: 'move one specific email to the Gmail trash (recoverable, never permanent)' },
  cal_list: { risk: 'low', desc: 'list events on your primary calendar' },
  cal_create: { risk: 'high', desc: 'create an event on your primary calendar' },
  cal_update: { risk: 'high', desc: 'change an event on your primary calendar' },
  cal_delete: { risk: 'high', desc: 'delete an event from your primary calendar' },
} as const;
type GwType = keyof typeof GW_ACTIONS;

export const gwHash = (id: string, type: string, args: Doc): string => crypto.createHash('sha256').update(canon({ id, type, args })).digest('hex');

const EMAIL_RE = /^[^\s@,<>]{1,64}@[^\s@,<>]{1,190}$/;
const MSG_ID_RE = /^[\w-]{6,64}$/;
const EVENT_ID_RE = /^[\w-]{5,300}$/;
const MAX_BODY = 50_000;

function isoTime(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 40 || /^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

function validateGw(type: unknown, a: Doc): { ok: true; type: GwType; args: Doc } | { ok: false; error: string } {
  const t = String(type ?? '') as GwType;
  if (!(t in GW_ACTIONS)) return { ok: false, error: `unknown gmail/calendar action "${String(type)}" (note: there is no permanent email delete, trash only)` };
  if (t === 'gmail_list') {
    const query = typeof a.query === 'string' ? a.query.slice(0, 200) : '';
    const max = Math.min(Math.max(Math.trunc(Number(a.max)) || 10, 1), 20);
    return { ok: true, type: t, args: { query, max } };
  }
  if (t === 'gmail_read' || t === 'gmail_trash') {
    const id = typeof a.messageId === 'string' && MSG_ID_RE.test(a.messageId) ? a.messageId : null;
    return id ? { ok: true, type: t, args: { messageId: id } } : { ok: false, error: `${t} needs a valid messageId` };
  }
  if (t === 'gmail_send') {
    const to = (typeof a.to === 'string' ? a.to.split(',') : Array.isArray(a.to) ? a.to : []).map((x) => String(x).trim()).filter(Boolean);
    if (!to.length || to.length > 5 || !to.every((x) => EMAIL_RE.test(x))) return { ok: false, error: 'gmail_send needs 1-5 plain recipient addresses' };
    const subject = typeof a.subject === 'string' ? a.subject.trim().slice(0, 200) : '';
    const body = typeof a.body === 'string' && a.body.length <= MAX_BODY ? a.body : null;
    if (!subject || body === null || !body.trim()) return { ok: false, error: 'gmail_send needs a subject (up to 200 chars) and a non-empty body (up to 50 KB)' };
    if (/[\r\n]/.test(to.join('') + subject)) return { ok: false, error: 'recipient and subject must be a single line' };
    return { ok: true, type: t, args: { to, subject, body } };
  }
  if (t === 'cal_list') {
    const timeMin = isoTime(a.timeMin) ?? new Date().toISOString();
    const timeMax = isoTime(a.timeMax) ?? new Date(Date.now() + 7 * 86_400_000).toISOString();
    const max = Math.min(Math.max(Math.trunc(Number(a.max)) || 10, 1), 20);
    return { ok: true, type: t, args: { timeMin, timeMax, max } };
  }
  if (t === 'cal_create') {
    const summary = typeof a.summary === 'string' ? a.summary.trim().slice(0, 200) : '';
    const start = isoTime(a.start); const end = isoTime(a.end);
    if (!summary || !start || !end || end <= start) return { ok: false, error: 'cal_create needs a summary and valid start/end times (end after start)' };
    const args: Doc = { summary, start, end };
    if (typeof a.description === 'string' && a.description.trim()) args.description = a.description.slice(0, 2000);
    if (typeof a.location === 'string' && a.location.trim()) args.location = a.location.slice(0, 200);
    return { ok: true, type: t, args };
  }
  // cal_update / cal_delete
  const id = typeof a.eventId === 'string' && EVENT_ID_RE.test(a.eventId) ? a.eventId : null;
  if (!id) return { ok: false, error: `${t} needs a valid eventId` };
  if (t === 'cal_delete') return { ok: true, type: t, args: { eventId: id } };
  const patch: Doc = {};
  if (typeof a.summary === 'string' && a.summary.trim()) patch.summary = a.summary.trim().slice(0, 200);
  if (a.start !== undefined) { const s = isoTime(a.start); if (!s) return { ok: false, error: 'bad start time' }; patch.start = s; }
  if (a.end !== undefined) { const e = isoTime(a.end); if (!e) return { ok: false, error: 'bad end time' }; patch.end = e; }
  if (typeof a.description === 'string' && a.description.trim()) patch.description = a.description.slice(0, 2000);
  if (typeof a.location === 'string' && a.location.trim()) patch.location = a.location.slice(0, 200);
  if (!Object.keys(patch).length) return { ok: false, error: 'cal_update needs at least one field to change' };
  return { ok: true, type: t, args: { eventId: id, patch } };
}

const PENDING_MINUTES = 15;
const MAX_MODEL_GW_PENDING = 3;

/** Stable stringify (sorted keys, any depth) so two proposals with the same meaning compare equal. */
function stable(x: any): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  return JSON.stringify(x) ?? '';
}

export async function queueGwAction(db: any, type: unknown, args: unknown, source: 'user' | 'model'): Promise<{ ok: true; id: string; deduped?: boolean } | { ok: false; error: string }> {
  const v = validateGw(type, (args && typeof args === 'object' ? args : {}) as Doc);
  if (!v.ok) return v;
  const token = await accessToken(db);
  if (!token) return { ok: false, error: 'Gmail/Calendar is not connected' };
  // DLP guards what leaves the account: never send or publish something that looks like a secret.
  const outbound = v.type === 'gmail_send' ? `${v.args.subject}\n${v.args.body}` : (v.args.description ?? '');
  if (outbound) {
    const f = dlp(outbound);
    if (!f.clean) return { ok: false, error: `blocked by DLP (${f.findings.join(', ')})` };
  }
  const now = new Date().toISOString();
  for (const o of await db.collection('gw_actions').find({ status: 'pending_approval' }).toArray()) {
    if (Date.now() - new Date(o.createdAt).getTime() > PENDING_MINUTES * 60_000) await db.collection('gw_actions').updateOne({ _id: o._id }, { $set: { status: 'expired' } });
  }
  const pend = await db.collection('gw_actions').find({ status: 'pending_approval' }).toArray();
  // One pending proposal per exact payload: an identical repeat returns the one already waiting instead of piling up copies.
  const dupe = pend.find((x: Doc) => x.type === v.type && stable(x.args) === stable(v.args));
  if (dupe) return { ok: true, id: String(dupe._id), deduped: true };
  if (pend.length >= 10) return { ok: false, error: 'too many waiting actions, decide on some first' };
  if (source === 'model' && pend.filter((x: Doc) => x.source === 'model').length >= MAX_MODEL_GW_PENDING) return { ok: false, error: 'JARVIS already has 3 Gmail/Calendar proposals waiting. Decide on those first.' };
  // Resolve what the ids point at NOW, so the approval screen names the exact email or event (display only, not part of the hash).
  const labels: Doc = {};
  if (v.type === 'gmail_read' || v.type === 'gmail_trash') {
    const m = await gmailMeta(token, String(v.args.messageId));
    if (!m) return { ok: false, error: 'no email with that id (or it is not readable)' };
    labels.message = { from: m.from, subject: m.subject, date: m.date };
  }
  if (v.type === 'cal_update' || v.type === 'cal_delete') {
    const e = await calEvent(token, String(v.args.eventId));
    if (!e) return { ok: false, error: 'no event with that id on the primary calendar' };
    labels.event = { summary: e.summary, start: e.start, end: e.end };
  }
  if (v.type === 'gmail_send') labels.send = { to: v.args.to, subject: v.args.subject, bodyChars: String(v.args.body).length, bodySha256: crypto.createHash('sha256').update(String(v.args.body)).digest('hex').slice(0, 16) };
  const id = 'gwa-' + crypto.randomBytes(6).toString('hex');
  await db.collection('gw_actions').insertOne({ _id: id, type: v.type, args: v.args, labels, hash: gwHash(id, v.type, v.args), status: 'pending_approval', source, createdAt: now });
  await audit(db, 'gw_action_proposed', id, `${v.type} by ${source}`);
  return { ok: true, id };
}

export async function decideGwAction(db: any, id: string, approve: boolean, hash: string): Promise<{ ok: true; result?: string; data?: Doc } | { ok: false; error: string }> {
  const a: Doc | null = await db.collection('gw_actions').findOne({ _id: id });
  if (!a || a.status !== 'pending_approval') return { ok: false, error: 'action is not waiting for approval' };
  if (Date.now() - new Date(a.createdAt).getTime() > PENDING_MINUTES * 60_000) { await db.collection('gw_actions').updateOne({ _id: id }, { $set: { status: 'expired' } }); return { ok: false, error: 'this proposal expired, ask again' }; }
  if (!approve) {
    await db.collection('gw_actions').updateOne({ _id: id }, { $set: { status: 'rejected' } });
    await audit(db, 'gw_action_rejected', id, a.type);
    return { ok: true };
  }
  if (!a.hash || hash !== a.hash || gwHash(id, a.type, a.args) !== a.hash) return { ok: false, error: 'approval must carry the hash of the exact payload shown' };
  await db.collection('gw_actions').updateOne({ _id: id }, { $set: { status: 'approved', approvedHash: a.hash, approvedAt: new Date().toISOString() } });
  await audit(db, 'gw_action_approved', id, a.type);
  let ok = false;
  let result = '';
  let data: Doc | undefined;
  try {
    const r = await runGw(db, a.type, a.args);
    ok = r.ok;
    result = r.result;
    data = r.data;
  } catch { result = 'failed'; }
  const stored = data ? JSON.stringify(data).slice(0, MAX_RESULT_CHARS) : '';
  await db.collection('gw_actions').updateOne({ _id: id }, { $set: { status: ok ? 'done' : 'failed', result: result.slice(0, 300), data: stored, finishedAt: new Date().toISOString() } });
  await audit(db, ok ? 'gw_action_done' : 'gw_action_failed', id, `${a.type}: ${result.slice(0, 120)}`);
  return ok ? { ok: true, result, data } : { ok: false, error: result };
}

/** Google's own error status and message (an API-level reason, never mail content), so a failed call says why instead of looking like an empty inbox. */
function googleFail(who: string, status: number, j: any): string {
  const why = String(j?.error?.message ?? j?.error_description ?? '').replace(/\s+/g, ' ').slice(0, 160);
  return `${who} said ${status}${why ? `: ${why}` : ''}`;
}

async function runGw(db: any, type: GwType, a: Doc): Promise<{ ok: boolean; result: string; data?: Doc }> {
  const token = await accessToken(db);
  if (!token) return { ok: false, result: 'Gmail/Calendar is not connected' };
  if (type === 'gmail_list') {
    const q = new URLSearchParams({ maxResults: String(a.max), fields: 'messages(id)' });
    if (a.query) q.set('q', String(a.query));
    const lr = await fetch(`${GMAIL}/messages?${q}`, { headers: hdr(token) });
    const l: any = await lr.json().catch(() => ({}));
    if (!lr.ok) return { ok: false, result: googleFail('Gmail', lr.status, l) };
    const ids: string[] = (l.messages ?? []).map((m: Doc) => String(m.id)).slice(0, Number(a.max));
    const metas: MsgMeta[] = [];
    for (const id of ids) { const m = await gmailMeta(token, id); if (m) metas.push(m); }
    return { ok: true, result: metas.length ? `${metas.length} email(s) listed (sender, subject, date only)` : '0 emails matched this search (Gmail answered normally, the list is empty)', data: { messages: metas } };
  }
  if (type === 'gmail_read') {
    const r = await fetch(`${GMAIL}/messages/${encodeURIComponent(a.messageId)}?format=full`, { headers: hdr(token) });
    const m: any = await r.json().catch(() => ({}));
    if (!r.ok || !m.id) return { ok: false, result: `Gmail said ${r.status}` };
    const parts: string[] = [];
    textParts(m.payload, parts);
    const attachments: string[] = [];
    const walk = (p: Doc): void => { if (p?.filename) attachments.push(String(p.filename).slice(0, 120)); for (const s of p?.parts ?? []) walk(s); };
    walk(m.payload);
    const body = (parts.join('\n') || '[no plain-text part: html-only or empty message, not shown]').slice(0, MAX_RESULT_CHARS);
    return { ok: true, result: `email read: "${String(headerOf(m, 'subject')).slice(0, 80)}"`, data: { from: String(headerOf(m, 'from')).slice(0, 200), to: String(headerOf(m, 'to')).slice(0, 200), subject: String(headerOf(m, 'subject')).slice(0, 200), date: String(headerOf(m, 'date')).slice(0, 80), body, attachments } };
  }
  if (type === 'gmail_send') {
    const encSubject = /[^\x20-\x7E]/.test(a.subject) ? `=?UTF-8?B?${Buffer.from(String(a.subject), 'utf8').toString('base64')}?=` : a.subject;
    const raw = [`To: ${(a.to as string[]).join(', ')}`, `Subject: ${encSubject}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', '', String(a.body)].join('\r\n');
    const r = await fetch(`${GMAIL}/messages/send`, { method: 'POST', headers: jhdr(token), body: JSON.stringify({ raw: b64url(raw) }) });
    const j: any = await r.json().catch(() => ({}));
    return { ok: r.ok, result: r.ok ? `email sent to ${(a.to as string[]).join(', ')}` : `Gmail said ${r.status}`, data: r.ok ? { messageId: j.id ?? null } : undefined };
  }
  if (type === 'gmail_trash') {
    // users.messages.trash ONLY: recoverable from the Gmail trash. users.messages.delete (permanent) is never called anywhere.
    const r = await fetch(`${GMAIL}/messages/${encodeURIComponent(a.messageId)}/trash`, { method: 'POST', headers: hdr(token) });
    return { ok: r.ok, result: r.ok ? 'email moved to the Gmail trash (recoverable there)' : `Gmail said ${r.status}` };
  }
  if (type === 'cal_list') {
    const q = new URLSearchParams({ timeMin: a.timeMin, timeMax: a.timeMax, maxResults: String(a.max), singleEvents: 'true', orderBy: 'startTime', fields: 'items(id,summary,start,end,location)' });
    const cr = await fetch(`${CAL}/calendars/primary/events?${q}`, { headers: hdr(token) });
    const j: any = await cr.json().catch(() => ({}));
    if (!cr.ok) return { ok: false, result: googleFail('Calendar', cr.status, j) };
    const events = (j.items ?? []).map((e: Doc) => ({ id: e.id, summary: String(e.summary ?? '').slice(0, 200), start: e.start?.dateTime ?? e.start?.date ?? '', end: e.end?.dateTime ?? e.end?.date ?? '', location: String(e.location ?? '').slice(0, 200) }));
    return { ok: true, result: `${events.length} event(s) on the primary calendar`, data: { events } };
  }
  const evBody = (x: Doc): Doc => {
    const e: Doc = {};
    if (x.summary) e.summary = x.summary;
    if (x.start) e.start = { dateTime: x.start };
    if (x.end) e.end = { dateTime: x.end };
    if (x.description) e.description = x.description;
    if (x.location) e.location = x.location;
    return e;
  };
  if (type === 'cal_create') {
    const r = await fetch(`${CAL}/calendars/primary/events?fields=id,summary,start,end`, { method: 'POST', headers: jhdr(token), body: JSON.stringify(evBody(a)) });
    const j: any = await r.json().catch(() => ({}));
    return { ok: r.ok, result: r.ok ? `event "${a.summary}" created` : `Calendar said ${r.status}`, data: r.ok ? { eventId: j.id ?? null } : undefined };
  }
  if (type === 'cal_update') {
    const r = await fetch(`${CAL}/calendars/primary/events/${encodeURIComponent(a.eventId)}?fields=id,summary,start,end`, { method: 'PATCH', headers: jhdr(token), body: JSON.stringify(evBody(a.patch)) });
    return { ok: r.ok, result: r.ok ? 'event updated' : `Calendar said ${r.status}` };
  }
  const r = await fetch(`${CAL}/calendars/primary/events/${encodeURIComponent(a.eventId)}`, { method: 'DELETE', headers: hdr(token) });
  return { ok: r.ok || r.status === 204, result: r.ok || r.status === 204 ? 'event deleted from the primary calendar' : `Calendar said ${r.status}` };
}

export async function listGwActions(db: any): Promise<Doc[]> {
  return (await db.collection('gw_actions').find({}).sort({ createdAt: -1 }).limit(15).toArray()).map((x: Doc) => ({ id: x._id, type: x.type, args: x.args, labels: x.labels ?? {}, hash: x.hash, status: x.status, source: x.source, createdAt: x.createdAt, result: x.result ?? null, data: x.data ?? null, desc: (GW_ACTIONS as Doc)[x.type]?.desc ?? '', risk: (GW_ACTIONS as Doc)[x.type]?.risk ?? 'high' }));
}
