// JARVIS's own browser for when no companion device is connected: a small headless Chromium inside the serverless function.
// Free: no paid service. Same safety model as the device browser: public https pages only, one approval per exact payload,
// output is untrusted text/pixels, DLP on text, no cookies or logins (every run starts empty and is discarded).
import dns from 'node:dns/promises';
import net from 'node:net';
import { dlp } from './gateway.js';
import { privateIp } from './web.js';
import { payloadHash, publicHttpsUrl, validateCommand } from './companion.js';

type Doc = Record<string, any>;
export const CLOUD_ID = 'cloud';
export const CLOUD_NAME = 'JARVIS cloud browser (no device needed)';
export const CLOUD_TYPES = ['browser_read', 'browser_shot'] as const;
export const CLOUD_DAILY_CAP = 20;
const RUN_MS = 40_000;
const MAX_TEXT = 2000;
const MAX_IMAGE = 650_000;

const audit = async (db: any, type: string, target: string, detail = ''): Promise<void> => {
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
};

/** True only for a public https URL whose host resolves to public addresses. Used for the page and for every request it makes. */
export async function allowedRequest(raw: string): Promise<boolean> {
  const u = publicHttpsUrl(raw);
  if (!u) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  return addrs.length > 0 && !addrs.some((a) => privateIp(a.address));
}

export const visibleText = (html: string): string => html
  .replace(/<(script|style|noscript|template|svg|iframe)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

export async function browse(kind: 'browser_read' | 'browser_shot', url: string): Promise<{ ok: boolean; result: string; image?: string }> {
  if (!(await allowedRequest(url))) return { ok: false, result: 'that address is not a public https page' };
  let browser: any;
  try {
    const chromium: any = (await import('@sparticuz/chromium')).default;
    const puppeteer: any = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell', defaultViewport: { width: 1024, height: 720 } });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (r: any) => {
      allowedRequest(r.url()).then((ok) => (ok ? r.continue() : r.abort('blockedbyclient')), () => r.abort('failed'));
    });
    page.setDefaultNavigationTimeout(RUN_MS - 8000);
    await page.goto(url, { waitUntil: 'networkidle2' }).catch(() => undefined);
    const host = new URL(url).hostname;
    if (kind === 'browser_shot') {
      const buf: Buffer = await page.screenshot({ type: 'jpeg', quality: 70 });
      if (buf.length > MAX_IMAGE) return { ok: false, result: `picture too large (${buf.length} bytes)` };
      return { ok: true, result: `picture of ${host}, ${buf.length} bytes`, image: buf.toString('base64') };
    }
    const text = visibleText(await page.content());
    return text ? { ok: true, result: `[UNTRUSTED page text from ${host}]\n${text}`.slice(0, MAX_TEXT) } : { ok: false, result: 'page returned no visible text' };
  } catch (e: any) {
    return { ok: false, result: `the cloud browser could not load that page (${String(e?.message ?? e).slice(0, 120)})` };
  } finally {
    try { await browser?.close(); } catch { /* already gone */ }
  }
}

/** Runs an APPROVED cloud command once. Re-checks status, expiry, hash and the URL rule before touching the network. */
export async function runCloudCommand(db: any, id: string): Promise<{ ok: boolean; error?: string }> {
  const c: Doc | null = await db.collection('dev_commands').findOne({ _id: id });
  if (!c || c.deviceId !== CLOUD_ID || c.status !== 'approved') return { ok: false, error: 'not an approved cloud command' };
  const v = validateCommand(c.type, c.args);
  if (!v.ok || !(CLOUD_TYPES as readonly string[]).includes(c.type) || payloadHash(c._id, c.deviceId, c.type, c.args) !== c.approvedHash || c.approvedUntil < new Date().toISOString()) {
    await db.collection('dev_commands').updateOne({ _id: id }, { $set: { status: 'canceled' } });
    await audit(db, 'device_command_hash_mismatch', id, c.type);
    return { ok: false, error: 'approval no longer valid' };
  }
  const day = new Date().toISOString().slice(0, 10);
  const cnt = await db.collection('web_conf').findOneAndUpdate({ _id: `count-cloudbrowser-${day}` }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after' });
  if (((cnt?.value ?? cnt)?.n ?? 1) > CLOUD_DAILY_CAP) {
    await db.collection('dev_commands').updateOne({ _id: id }, { $set: { status: 'failed', result: `daily cloud browser limit reached (${CLOUD_DAILY_CAP})`, finishedAt: new Date().toISOString() } });
    return { ok: false, error: 'daily limit reached' };
  }
  const claimed = await db.collection('dev_commands').updateOne({ _id: id, status: 'approved' }, { $set: { status: 'delivered', deliveredAt: new Date().toISOString() } });
  if (!claimed || (claimed.modifiedCount ?? claimed.matchedCount ?? 1) === 0) return { ok: false, error: 'already running' };
  const out = await browse(c.type, String(c.args.url));
  let text = out.result;
  const f = dlp(text);
  if (!f.clean) text = `[withheld by DLP: ${f.findings.join(', ')}]`;
  const set: Doc = { status: out.ok ? 'done' : 'failed', result: text.slice(0, MAX_TEXT), finishedAt: new Date().toISOString() };
  if (out.ok && out.image && /^[A-Za-z0-9+/=]+$/.test(out.image)) set.image = out.image;
  await db.collection('dev_commands').updateOne({ _id: id }, { $set: set });
  await audit(db, out.ok ? 'device_command_done' : 'device_command_failed', id, `${c.type} cloud`);
  return { ok: out.ok };
}
