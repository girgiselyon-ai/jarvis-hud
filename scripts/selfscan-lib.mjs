// Build-time checks for the Security & Self-Audit scan. Defensive only: it reads our own source and our own build output.
// Nothing here touches the network except `npm audit`, which asks the npm registry about our own dependency list.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** Which of our API files check for a session, a server passcode or a device token, and which limit attempts. */
export function classifyRoutes(files) {
  return files.map(({ name, text }) => ({
    route: '/api/' + name.replace(/\.ts$/, ''),
    session: /requireSession\s*\(|getSession\s*\(/.test(text),
    serverPasscode: /MEMORY_TOKEN/.test(text),
    deviceToken: /authDevice\s*\(/.test(text),
    attemptLimit: /\b429\b/.test(text),
  }));
}

const SECRET_PATTERNS = [
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/g],
  ['OpenAI-style secret key', /\bsk-[A-Za-z0-9_-]{24,}/g],
  ['GitHub token', /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['Groq key', /\bgsk_[A-Za-z0-9]{30,}/g],
  ['Tavily key', /\btvly-[A-Za-z0-9_-]{20,}/g],
  ['Database URL with credentials', /mongodb(\+srv)?:\/\/[^\s"'`/:]+:[^\s"'`@]+@/g],
  ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
];

/** Looks for secrets in the files a browser would download. Never returns the matched text, only what kind and where. */
/** Build-system markers whose names look secret-like but whose values are public labels (for example the CI vendor name). Exact names only. */
export const KNOWN_NON_SECRET_ENV = ['TURBO_CI_VENDOR_ENV_KEY'];

export function scanBundle(files, envValues = []) {
  const hits = [];
  for (const { name, text } of files) {
    for (const [kind, re] of SECRET_PATTERNS) {
      const n = (text.match(re) ?? []).length;
      if (n) hits.push({ kind, file: name, count: n });
    }
    for (const e of envValues) {
      const v = typeof e === 'string' ? e : e.value; const n = typeof e === 'string' ? null : e.name;
      // Only the variable NAME and the value length are reported, never the value.
      if (v.length >= 12 && text.includes(v)) hits.push({ kind: 'Value of a server environment variable', envName: n, length: v.length, file: name, count: 1 });
    }
  }
  return hits;
}

/** Reads the cookie flags straight from the line that sets our session cookie. */
export function cookieFlags(sessionText) {
  const m = sessionText.match(/Set-Cookie['"`]\s*,\s*`([^`]*)`/);
  if (!m) return { found: false, flags: [] };
  const line = m[1];
  const has = (f) => new RegExp(`;\\s*${f}(;|$|=)`, 'i').test(line);
  return { found: true, httpOnly: has('HttpOnly'), secure: has('Secure'), sameSite: (line.match(/SameSite=(\w+)/i) ?? [])[1] ?? null, path: (line.match(/Path=([^;]+)/i) ?? [])[1] ?? null };
}

/** Risky patterns in our own client and API source. Counts only; a hit is a prompt to look, not proof of a bug. */
export function sourcePatterns(files) {
  const rules = [
    ['innerHTML or dangerouslySetInnerHTML', /dangerouslySetInnerHTML|\.innerHTML\s*=/g],
    ['eval or new Function', /\beval\s*\(|new Function\s*\(/g],
    ['wildcard CORS header', /Access-Control-Allow-Origin['"`]\s*,\s*['"`]\*/g],
    ['child_process use', /child_process|execSync|spawnSync/g],
  ];
  return rules.map(([label, re]) => ({ label, count: files.reduce((a, f) => a + (f.text.match(re) ?? []).length, 0), files: files.filter((f) => (f.text.match(re) ?? []).length).map((f) => f.name) }));
}

/** Turns `npm audit --json` output into a short summary. */
export function parseAudit(json) {
  const v = json?.metadata?.vulnerabilities;
  if (!v) return null;
  const items = Object.values(json.vulnerabilities ?? {}).map((x) => ({ name: x.name, severity: x.severity, direct: !!x.isDirect, fixAvailable: x.fixAvailable === true ? 'yes' : x.fixAvailable ? 'yes, breaking change' : 'no' }));
  return { total: v.total ?? 0, critical: v.critical ?? 0, high: v.high ?? 0, moderate: v.moderate ?? 0, low: v.low ?? 0, items: items.slice(0, 20) };
}

function readDir(dir, ext) {
  try { return fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') })); } catch { return []; }
}
function walk(dir, out = []) {
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name) && !/selfscan-static\.generated/.test(e.name)) out.push({ name: path.relative(process.cwd(), p), text: fs.readFileSync(p, 'utf8') }); } } catch { /* missing dir */ }
  return out;
}

export function buildStatic(root = process.cwd(), { runAudit = true } = {}) {
  const cwd = process.cwd(); process.chdir(root);
  try {
    const routes = classifyRoutes(readDir('api', '.ts'));
    let sessionText = ''; try { sessionText = fs.readFileSync('api/_lib/session.ts', 'utf8'); } catch { /* none */ }
    const dist = readDir('dist/assets', '.js').concat(readDir('dist', '.html'));
    const secretish = Object.entries(process.env).filter(([k]) => /KEY|TOKEN|SECRET|PASSWORD|URI|PASSCODE/i.test(k)).map(([k, v]) => ({ name: k, value: String(v ?? '') })).filter((e) => e.value.length >= 12);
    const excluded = secretish.filter((e) => KNOWN_NON_SECRET_ENV.includes(e.name)).map((e) => e.name);
    const envValues = secretish.filter((e) => !KNOWN_NON_SECRET_ENV.includes(e.name));
    let audit = { ran: false, reason: 'not run' };
    if (runAudit) {
      const r = spawnSync('npm', ['audit', '--omit=dev', '--json'], { encoding: 'utf8', timeout: 90_000 });
      try { const parsed = parseAudit(JSON.parse(r.stdout || '{}')); audit = parsed ? { ran: true, ...parsed } : { ran: false, reason: 'npm audit returned no vulnerability metadata (registry unreachable or no lockfile)' }; }
      catch { audit = { ran: false, reason: 'npm audit output could not be read' }; }
    }
    let vercel = {}; try { vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8')); } catch { /* none */ }
    return {
      generatedAt: new Date().toISOString(),
      commit: process.env.VERCEL_GIT_COMMIT_SHA ? String(process.env.VERCEL_GIT_COMMIT_SHA).slice(0, 7) : null,
      onVercel: !!process.env.VERCEL,
      routes,
      cookie: cookieFlags(sessionText),
      bundle: { filesScanned: dist.length, hits: scanBundle(dist, envValues), envValuesChecked: envValues.length, excluded },
      source: sourcePatterns([...walk('src'), ...walk('api')]),
      audit,
      configuredHeaders: Array.isArray(vercel.headers) ? vercel.headers.length : 0,
    };
  } finally { process.chdir(cwd); }
}
