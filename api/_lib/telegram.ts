/** Telegram: notices out, and messages in that only become work after the owner approves them in the app.
 *
 *  The bot token and the webhook secret live in server variables and are never returned, logged or written to the
 *  repo. With no token everything is OFF and says so instead of pretending a message went out.
 *
 *  A message arriving from Telegram is UNTRUSTED DATA. It is stored, shown, and answered with one short line. It is
 *  never executed: approving it in the app is what turns it into a task, and the task engine keeps its own gates.
 */
import crypto from 'node:crypto';
import { collection } from './data/collections.js';
import { brainAudit } from './brain.js';
import { dlp } from './gateway.js';
import { createTask } from './tasks.js';

type Doc = Record<string, any>;
const inboxCol = (db: any): any => collection(db, 'tg_inbox').raw;

const now = () => new Date().toISOString();
/**
 * Stored stamps must strictly increase. Two messages can arrive in the same millisecond (a test, or a
 * fast double send), and the inbox is ordered by receivedAt alone: equal stamps leave the order up to
 * the store, so the newest message could sit second and a decision lands on the wrong one.
 */
let lastStamp = 0;
const nextStamp = (): string => {
  const t = Math.max(Date.now(), lastStamp + 1);
  lastStamp = t;
  return new Date(t).toISOString();
};
const clip = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);
const API = 'https://api.telegram.org';

export interface TgStatus {
  mode: 'LIVE' | 'OFF';
  chat: 'set' | 'missing';
  webhookSecret: 'set' | 'missing';
  reason: string;
}

export function tgStatus(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>): TgStatus {
  const token = String(env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const chat = String(env.TELEGRAM_CHAT_ID ?? '').trim();
  const secret = String(env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  const mode = token && chat ? 'LIVE' : 'OFF';
  return {
    mode,
    chat: chat ? 'set' : 'missing',
    webhookSecret: secret ? 'set' : 'missing',
    reason:
      mode === 'LIVE'
        ? 'Telegram is connected: notices go to the chat you set, and messages from it wait for your approval here.'
        : !token
          ? 'Not connected: there is no Telegram bot token on the server, so nothing is sent and nothing is received.'
          : 'Not connected: the bot token is set but TELEGRAM_CHAT_ID is missing, so there is no chat to send to.',
  };
}

/** One notice out. Never invents a success: with no token it reports OFF. */
export async function tgSend(db: any, textRaw: unknown, f: any = fetch as any): Promise<Doc> {
  const st = tgStatus();
  const text = clip(textRaw, 4000);
  if (!text) return { ok: false, error: 'nothing to send' };
  if (st.mode !== 'LIVE') {
    await brainAudit(db, 'tg_mock', 'telegram', st.reason);
    return { ok: false, error: st.reason, mode: 'OFF' };
  }
  const f2 = dlp(text);
  if (!f2.clean) return { ok: false, error: `blocked by DLP (${f2.findings.join(', ')}): nothing was sent` };
  try {
    const r = await f(`${API}/bot${String(process.env.TELEGRAM_BOT_TOKEN).trim()}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: String(process.env.TELEGRAM_CHAT_ID).trim(), text, disable_web_page_preview: true }),
    });
    const j: Doc = await r.json().catch(() => ({}));
    if (!r.ok || j?.ok !== true) {
      await brainAudit(db, 'tg_send_failed', 'telegram', `HTTP ${r.status}${j?.description ? ' ' + String(j.description).slice(0, 100) : ''}`);
      return { ok: false, error: `Telegram said ${r.status}${j?.description ? ': ' + String(j.description).slice(0, 120) : ''}` };
    }
    await brainAudit(db, 'tg_sent', 'telegram', text.slice(0, 80));
    return { ok: true, sent: true };
  } catch {
    await brainAudit(db, 'tg_send_failed', 'telegram', 'unreachable');
    return { ok: false, error: 'Telegram was unreachable' };
  }
}

/** The secret header Telegram sends is the only proof that a webhook call is really from Telegram. */
export function tgSecretOk(header: unknown, env: Record<string, string | undefined> = process.env as Record<string, string | undefined>): boolean {
  const want = String(env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  const got = String(header ?? '').trim();
  if (!want || !got || want.length !== got.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
  } catch {
    return false;
  }
}

/** A message from Telegram is stored as data and answered once. It never runs anything. */
export async function tgInbound(db: any, update: Doc, secretHeader: unknown, f: any = fetch as any): Promise<Doc> {
  if (!tgSecretOk(secretHeader)) {
    await brainAudit(db, 'tg_rejected', 'telegram', 'a webhook call without the right secret');
    return { ok: false, error: 'secret header missing or wrong' };
  }
  const msg = update?.message ?? update?.edited_message ?? null;
  const chatId = String(msg?.chat?.id ?? '').trim();
  const text = clip(msg?.text ?? msg?.caption, 2000);
  if (!chatId || !text) return { ok: true, ignored: 'not a text message' };
  const allowed = String(process.env.TELEGRAM_CHAT_ID ?? '').trim();
  if (!allowed || chatId !== allowed) {
    await brainAudit(db, 'tg_rejected', 'telegram', `a message from an unknown chat (${chatId.slice(0, 20)})`);
    return { ok: true, ignored: 'unknown chat: the message was recorded as rejected and nothing else happened' };
  }
  const id = 'tg-' + crypto.randomBytes(6).toString('hex');
  await inboxCol(db).insertOne({ _id: id, chatId, text, status: 'waiting_approval', receivedAt: nextStamp(), source: 'telegram' });
  await brainAudit(db, 'tg_received', id, text.slice(0, 80));
  void tgSend(db, 'Recorded. It waits for your approval in JARVIS before anything runs.', f);
  return { ok: true, id };
}

export async function tgInbox(db: any): Promise<Doc> {
  const rows: Doc[] = await inboxCol(db).find({}).sort({ receivedAt: -1 }).toArray();
  return { status: tgStatus(), items: rows.slice(0, 20).map((r) => ({ id: r._id, text: r.text, status: r.status, receivedAt: r.receivedAt, taskId: r.taskId ?? null })) };
}

/** Approving a Telegram message turns it into a task with that text as its goal. The task engine keeps its gates. */
export async function tgDecide(db: any, idRaw: unknown, approve: boolean): Promise<Doc> {
  const id = clip(idRaw, 60);
  const row: Doc | null = id ? await inboxCol(db).findOne({ _id: id }) : null;
  if (!row) return { ok: false, error: 'no such message' };
  if (row.status !== 'waiting_approval') return { ok: false, error: 'that message is already decided' };
  if (!approve) {
    await inboxCol(db).updateOne({ _id: id }, { $set: { status: 'rejected', decidedAt: now() } });
    await brainAudit(db, 'tg_declined', id, 'declined');
    return { ok: true, status: 'rejected' };
  }
  const t: Doc = await createTask(db, { goal: row.text });
  if (!t.ok) {
    await inboxCol(db).updateOne({ _id: id }, { $set: { status: 'failed', error: String(t.error ?? 'task refused'), decidedAt: now() } });
    return { ok: false, error: String(t.error ?? 'the task engine refused it') };
  }
  const taskId = String(t.task?._id ?? '');
  await inboxCol(db).updateOne({ _id: id }, { $set: { status: 'approved', taskId, decidedAt: now() } });
  await brainAudit(db, 'tg_approved', id, `task ${taskId}`);
  return { ok: true, status: 'approved', taskId };
}
