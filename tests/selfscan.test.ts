import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KNOWN_NON_SECRET_ENV, classifyRoutes, scanBundle, cookieFlags, parseAudit } from '../scripts/selfscan-lib.mjs';
import { runSelfScan, allowedHosts } from '../api/_lib/selfscan.ts';
import { fakeDb } from './fakedb.ts';
import handler from '../api/companion.ts';
import { CHAIN } from '../src/lib/securityKb.ts';

const STATIC = {
  generatedAt: '2026-12-01T00:00:00Z', commit: 'abc1234', onVercel: true,
  routes: [
    { route: '/api/ping', session: false, serverPasscode: false, deviceToken: false, attemptLimit: false },
    { route: '/api/status', session: false, serverPasscode: false, deviceToken: false, attemptLimit: false },
    { route: '/api/tasks', session: true, serverPasscode: false, deviceToken: false, attemptLimit: false },
    { route: '/api/chat', session: true, serverPasscode: false, deviceToken: false, attemptLimit: false },
    { route: '/api/auth', session: true, serverPasscode: true, deviceToken: false, attemptLimit: true },
    { route: '/api/setup', session: true, serverPasscode: true, deviceToken: false, attemptLimit: true },
  ],
  cookie: { found: true, httpOnly: true, secure: true, sameSite: 'Strict', path: '/' },
  bundle: { filesScanned: 3, hits: [], envValuesChecked: 2 },
  source: [{ label: 'eval or new Function', count: 0, files: [] }],
  audit: { ran: true, total: 2, critical: 0, high: 1, moderate: 1, low: 0, items: [{ name: 'x', severity: 'high', fixAvailable: 'yes' }] },
};
const hdrs = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
const fakeFetch = (table: Record<string, { status: number; headers?: Record<string, string>; body?: string }>) => async (url: string) => {
  const p = new URL(url).pathname; const r = table[p] ?? { status: 404 };
  return { status: r.status, headers: hdrs(r.headers ?? {}), text: async () => r.body ?? '' };
};
const GOOD = { '/': { status: 200 }, '/api/ping': { status: 200, body: '{"ok":true}' }, '/api/status': { status: 200, body: '{"ok":true}' }, '/api/tasks': { status: 401 }, '/api/chat': { status: 405 }, '/api/auth': { status: 200, body: '{"locked":true}' }, '/api/setup': { status: 200, body: '{"needsSetup":false}' } };

test('route classification reads the guard calls', () => {
  const r = classifyRoutes([{ name: 'a.ts', text: 'requireSession(req)' }, { name: 'b.ts', text: 'export default 1' }, { name: 'c.ts', text: 'if (x) return 429' }]);
  assert.equal(r[0].session, true); assert.equal(r[1].session, false); assert.equal(r[2].attemptLimit, true);
});

test('bundle scan finds key formats and env values without returning the value', () => {
  const key = 'AIza' + 'a'.repeat(35);
  const hits = scanBundle([{ name: 'x.js', text: `var k="${key}";var z="supersecretvalue123"` }], ['supersecretvalue123']);
  assert.equal(hits.length, 2);
  assert.ok(!JSON.stringify(hits).includes(key) && !JSON.stringify(hits).includes('supersecretvalue123'));
  assert.equal(scanBundle([{ name: 'y.js', text: 'console.log(1)' }], ['short']).length, 0);
});

test('a bundle hit names the variable and its length, never the value', () => {
  const hits = scanBundle([{ name: 'x.js', text: 'var a="abcdefghij-0123456789"' }], [{ name: 'MY_SECRET', value: 'abcdefghij-0123456789' }]);
  assert.equal(hits[0].envName, 'MY_SECRET'); assert.equal(hits[0].length, 21);
  assert.ok(!JSON.stringify(hits).includes('abcdefghij'));
});

test('cookie flags are parsed from the real session file', async () => {
  const fs = await import('node:fs');
  const c = cookieFlags(fs.readFileSync('api/_lib/session.ts', 'utf8'));
  assert.equal(c.found, true); assert.equal(c.httpOnly, true); assert.equal(c.secure, true); assert.equal(c.sameSite, 'Strict');
  assert.equal(cookieFlags('nothing').found, false);
});

test('audit output is summarised, and junk is not turned into a green result', () => {
  assert.equal(parseAudit({}), null);
  assert.equal(parseAudit({ metadata: { vulnerabilities: { total: 2, high: 1, moderate: 1 } }, vulnerabilities: { a: { name: 'a', severity: 'high', fixAvailable: true } } })!.high, 1);
});

test('missing build report and unknown host give NOT CHECKED, never ok', async () => {
  const r = await runSelfScan({ host: 'evil.example', env: { VERCEL_URL: 'mine.vercel.app' }, staticScan: { generatedAt: null }, fetchImpl: async () => { throw new Error('must not be called'); } });
  assert.equal(r.summary.ok, 0); assert.ok(r.summary.not_checked >= 6); assert.equal(r.environment.liveChecks, false);
});

test('SSRF guard: only a configured deployment host is probed', () => {
  assert.deepEqual(allowedHosts({ VERCEL_URL: 'A.vercel.app', SELFSCAN_ALLOW_HOST: ' b.app ' }), ['a.vercel.app', 'b.app']);
  assert.deepEqual(allowedHosts({}), []);
});

test('live checks: missing headers are findings, guarded routes must refuse', async () => {
  const r = await runSelfScan({ host: 'mine.vercel.app', env: { VERCEL_URL: 'mine.vercel.app' }, staticScan: STATIC, fetchImpl: fakeFetch(GOOD) });
  assert.equal(r.environment.liveChecks, true);
  const f = (id: string) => r.findings.find((x) => x.id === id)!;
  assert.equal(f('hdr-content-security-policy').status, 'finding');
  assert.equal(f('probe-/api/tasks').status, 'ok');
  assert.equal(f('audit').status, 'finding'); assert.equal(f('audit').severity, 'high');
  for (const x of r.findings) { assert.ok(x.checked && x.found && x.how, x.id); }
});

test('live checks: a protected route that answers 200 is a high finding; headers present pass', async () => {
  const all = { 'strict-transport-security': 'max-age=1', 'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()' };
  const r = await runSelfScan({ host: 'mine.vercel.app', env: { VERCEL_URL: 'mine.vercel.app' }, staticScan: STATIC, fetchImpl: fakeFetch({ ...GOOD, '/': { status: 200, headers: all }, '/api/tasks': { status: 200, body: '{"items":[]}' } }) });
  assert.equal(r.findings.find((x) => x.id === 'hdr-strict-transport-security')!.status, 'ok');
  assert.equal(r.findings.find((x) => x.id === 'hdr-frame')!.status, 'ok');
  const t = r.findings.find((x) => x.id === 'probe-/api/tasks')!; assert.equal(t.status, 'finding'); assert.equal(t.severity, 'high');
});

test('a platform access wall is reported as NOT CHECKED', async () => {
  const wall = { status: 401, headers: { 'x-vercel-id': 'x' }, body: 'Authentication Required' };
  const r = await runSelfScan({ host: 'mine.vercel.app', env: { VERCEL_URL: 'mine.vercel.app' }, staticScan: STATIC, fetchImpl: fakeFetch({ '/': wall, '/api/ping': wall, '/api/status': wall, '/api/tasks': wall, '/api/chat': wall, '/api/auth': wall, '/api/setup': wall }) });
  assert.equal(r.environment.liveChecks, false);
  assert.equal(r.findings.find((x) => x.id === 'live')!.status, 'not_checked');
});

test('a secret-looking field on a public route is flagged', async () => {
  const r = await runSelfScan({ host: 'mine.vercel.app', env: { VERCEL_URL: 'mine.vercel.app' }, staticScan: STATIC, fetchImpl: fakeFetch({ ...GOOD, '/api/status': { status: 200, body: '{"apiKey":"x"}' } }) });
  assert.equal(r.findings.find((x) => x.id === 'probe-/api/status')!.status, 'finding');
});

test('selfscan_run needs a session', async () => {
  process.env.JARVIS_TEST_DB = '1'; (globalThis as any).__jarvisTestDb = fakeDb();
  const out: any = { status: 0 }; const res: any = { setHeader() {}, status(c: number) { out.status = c; return res; }, json() { return res; }, end() { return res; } };
  await handler({ method: 'POST', body: { action: 'selfscan_run' }, headers: {}, query: {} }, res);
  assert.equal(out.status, 401);
});

test('knowledge base has no tool names or exploit recipes', () => {
  const text = JSON.stringify(CHAIN).toLowerCase();
  for (const bad of ['metasploit', 'artex', 'sqlmap', 'payload:', 'exploit code']) assert.ok(!text.includes(bad), bad);
});

test('vercel.json sets the security headers the scan asks for', async () => {
  const fs = await import('node:fs');
  const h = Object.fromEntries(JSON.parse(fs.readFileSync('vercel.json', 'utf8')).headers[0].headers.map((x: any) => [x.key.toLowerCase(), x.value]));
  for (const k of ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy']) assert.ok(h[k], k);
  assert.match(h['content-security-policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(h['content-security-policy'], /script-src[^;]*unsafe-(inline|eval)/);
});

test('only exact known build labels are excluded from the env-value search', () => {
  assert.deepEqual(KNOWN_NON_SECRET_ENV, ['TURBO_CI_VENDOR_ENV_KEY']);
});
