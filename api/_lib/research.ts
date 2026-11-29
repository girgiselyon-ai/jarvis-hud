// Deep research helpers: guarded page fetch, text extraction, quote extraction and in-code quote verification.
// Idea inspired by Mark-LVII (CC BY-NC 4.0), see NOTICE.md. Independent TypeScript implementation.
import dns from 'node:dns/promises';
import net from 'node:net';

export const MAX_BYTES = 1_000_000;
export const MAX_SOURCES = 5;

export const isPrivateIp = (ip: string): boolean => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  if (l.startsWith('::ffff:')) return isPrivateIp(l.slice(7));
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
};

/** Returns an error string when the URL must not be fetched, else null. */
export async function checkUrl(raw: string): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'not a valid URL';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'only http and https';
  if (u.username || u.password) return 'URL carries credentials';
  if (u.port && !['80', '443'].includes(u.port)) return 'unusual port';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return 'local address';
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((r) => r.address);
  if (!ips.length) return 'host does not resolve';
  if (ips.some(isPrivateIp)) return 'private network address';
  return null;
}

export const htmlToText = (html: string): string =>
  html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

export interface Page { url: string; title: string; text: string }
type Fetcher = (url: string, init: any) => Promise<any>;

export async function fetchPage(url: string, f: Fetcher = fetch as any): Promise<{ ok: true; page: Page } | { ok: false; error: string }> {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const bad = await checkUrl(cur);
    if (bad) return { ok: false, error: bad };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await f(cur, { redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': 'JARVIS-research/1.0 (personal)', accept: 'text/html,text/plain' } });
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const loc = r.headers.get('location');
        if (!loc) return { ok: false, error: 'redirect without location' };
        cur = new URL(loc, cur).toString();
        continue;
      }
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
      const ct = String(r.headers.get('content-type') ?? '');
      if (!/text\/(html|plain)|application\/xhtml/.test(ct)) return { ok: false, error: `unsupported type ${ct.slice(0, 40)}` };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BYTES) return { ok: false, error: 'page larger than 1 MB' };
      const raw = buf.toString('utf8');
      const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1]?.replace(/\s+/g, ' ').trim().slice(0, 140) ?? cur;
      return { ok: true, page: { url: cur, title, text: ct.includes('plain') ? raw.replace(/\s+/g, ' ').trim() : htmlToText(raw) } };
    } catch (e: any) {
      return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : String(e?.message ?? e).slice(0, 80) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: 'too many redirects' };
}

export const extractQuotes = (modelText: string, max = 3): string[] =>
  modelText
    .split('\n')
    .map((l) => /^\s*QUOTE:\s*(.+)$/i.exec(l)?.[1]?.trim().replace(/^["“]|["”]$/g, '').trim())
    .filter((q): q is string => !!q && q.length >= 20 && q.length <= 400)
    .slice(0, max);

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** A quote counts as verified only if it appears word for word (case, spacing and quote style ignored) in the saved page. */
export const verifyQuote = (quote: string, pageText: string): boolean => norm(pageText).includes(norm(quote));
