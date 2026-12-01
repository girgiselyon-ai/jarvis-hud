// Self scan: defensive, read-only checks of this app's own deployment. It is NOT a penetration test.
// Build-time facts come from scripts/selfscan-static.mjs (source, build output, npm audit). Live facts come from plain GET requests
// to our own routes without credentials, to see what an outsider would see. Nothing is changed, sent or attacked.
import { STATIC_SCAN } from './selfscan-static.generated.js';

export type Status = 'ok' | 'finding' | 'info' | 'not_checked';
export interface Finding { id: string; area: string; title: string; status: Status; severity?: 'high' | 'medium' | 'low'; checked: string; found: string; how: string; fix?: string }
export interface Report {
  ranAt: string; environment: { host: string | null; deployed: boolean; liveChecks: boolean }; build: { generatedAt: string | null; commit: string | null; onVercel: boolean };
  findings: Finding[]; summary: { ok: number; finding: number; info: number; not_checked: number }; limits: string[];
}

export const LIMITS = [
  'This is not a penetration test. It does not prove the app has no vulnerabilities.',
  'It checks a short, fixed list of things. Anything not on the list was not looked at.',
  'It does not test logic bugs, who-can-see-what between users, or what happens under a real attack.',
  'It does not test the database host, Google or provider accounts, the network around the server, or any third-party service.',
  'It does not send POST requests or log in, so protected actions are checked by reading code and by the unauthenticated response, not by exercising them.',
  'A "found nothing" result means only that these checks found nothing at this moment.',
];

const EXPECTED_PUBLIC = new Set(['/api/ping', '/api/status']);
const BY_DESIGN_PUBLIC = new Set(['/api/ping', '/api/status', '/api/setup', '/api/auth']);
const HEADERS: Array<{ name: string; label: string; why: string; severity: 'medium' | 'low' }> = [
  { name: 'strict-transport-security', label: 'Strict-Transport-Security (HSTS)', why: 'tells browsers to use HTTPS only', severity: 'low' },
  { name: 'content-security-policy', label: 'Content-Security-Policy', why: 'limits which scripts and connections a page may use, which reduces the damage of injected script', severity: 'medium' },
  { name: 'x-content-type-options', label: 'X-Content-Type-Options', why: 'stops browsers guessing file types', severity: 'low' },
  { name: 'referrer-policy', label: 'Referrer-Policy', why: 'limits what address information is sent to other sites', severity: 'low' },
  { name: 'permissions-policy', label: 'Permissions-Policy', why: 'turns off browser features the app does not use (camera, location and so on)', severity: 'low' },
];

const SECRETISH = /key|token|secret|password|passcode|uri|credential/i;

export function allowedHosts(env: Record<string, string | undefined>): string[] {
  return [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL, ...(env.SELFSCAN_ALLOW_HOST ?? '').split(',')].map((s) => (s ?? '').trim().toLowerCase()).filter(Boolean);
}

type Fetcher = (url: string, init?: any) => Promise<{ status: number; headers: { get(n: string): string | null }; text(): Promise<string> }>;

async function probe(f: Fetcher, url: string): Promise<{ status: number; headers: { get(n: string): string | null }; body: string } | { error: string }> {
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 5000);
    const r = await f(url, { method: 'GET', redirect: 'manual', signal: ac.signal, headers: { 'user-agent': 'jarvis-selfscan' } });
    const body = (await r.text()).slice(0, 4000); clearTimeout(t);
    return { status: r.status, headers: r.headers, body };
  } catch (e: any) { return { error: String(e?.name === 'AbortError' ? 'timed out after 5 s' : e?.message ?? e).slice(0, 80) }; }
}

export async function runSelfScan(opts: { host: string | null; env: Record<string, string | undefined>; fetchImpl?: Fetcher; now?: Date; staticScan?: any }): Promise<Report> {
  const S = opts.staticScan ?? STATIC_SCAN; const F: Finding[] = [];
  const have = !!S?.generatedAt;
  const add = (f: Finding) => F.push(f);

  // ---- build-time checks ----
  if (!have) {
    for (const [id, title] of [['audit', 'Dependency vulnerabilities'], ['bundle', 'Secrets in the browser bundle'], ['cookie', 'Session cookie flags'], ['routes', 'Which routes check for a session'], ['source', 'Risky code patterns']] as const)
      add({ id, area: 'build', title, status: 'not_checked', checked: title, found: 'No build-time report is present in this deployment.', how: 'The build step writes the report. This is a local or development build, so it did not run.' });
  } else {
    const a = S.audit;
    if (!a?.ran) add({ id: 'audit', area: 'dependencies', title: 'Dependency vulnerabilities', status: 'not_checked', checked: 'Known vulnerabilities in the packages the app ships (npm audit, production packages only)', found: 'The check did not run: ' + (a?.reason ?? 'unknown reason') + '.', how: 'npm audit runs during the build and asks the npm registry. It could not complete, so nothing is reported as safe.' });
    else add({ id: 'audit', area: 'dependencies', title: 'Dependency vulnerabilities', status: a.total ? 'finding' : 'ok', severity: a.critical || a.high ? 'high' : a.total ? 'medium' : undefined, checked: 'Known vulnerabilities in the packages the app ships (npm audit, production packages only)', found: a.total ? `${a.total} vulnerable package(s): ${a.critical} critical, ${a.high} high, ${a.moderate} moderate, ${a.low} low. ` + (a.items ?? []).map((i: any) => `${i.name} (${i.severity}, fix: ${i.fixAvailable})`).join('; ') : 'No known vulnerabilities in the production packages.', how: `npm audit --omit=dev, run during the build on ${S.generatedAt}. It only knows vulnerabilities that are already published.`, fix: a.total ? 'Update the listed packages, test, then redeploy. Packages marked "breaking change" need a code check first.' : undefined });

    const b = S.bundle;
    add({ id: 'bundle', area: 'secrets', title: 'Secrets in the browser bundle', status: b?.hits?.length ? 'finding' : 'ok', severity: b?.hits?.length ? 'high' : undefined, checked: 'Whether any key, token, database address or private key was shipped inside the files every visitor downloads', found: b?.hits?.length ? b.hits.map((h: any) => `${h.kind}${h.envName ? ' ' + h.envName + ' (' + h.length + ' characters)' : ''} in ${h.file} (${h.count})`).join('; ') + '. The values are not shown here.' : `Nothing matched in ${b?.filesScanned ?? 0} client file(s).`, how: `Pattern search over the built client files for common key formats, plus an exact search for the value of ${b?.envValuesChecked ?? 0} secret-looking server setting(s) present at build time. It cannot recognise a secret with an unusual format.${b?.excluded?.length ? ' Left out as known non-secret build labels: ' + b.excluded.join(', ') + '.' : ''}`, fix: b?.hits?.length ? 'Remove the secret from client code, rotate it at the provider, redeploy.' : undefined });

    const c = S.cookie;
    const cookieOk = c?.found && c.httpOnly && c.secure && /^(strict|lax)$/i.test(c.sameSite ?? '');
    add({ id: 'cookie', area: 'session', title: 'Session cookie flags', status: cookieOk ? 'ok' : 'finding', severity: cookieOk ? undefined : 'high', checked: 'HttpOnly, Secure and SameSite on the session cookie', found: c?.found ? `HttpOnly: ${c.httpOnly ? 'yes' : 'NO'}; Secure: ${c.secure ? 'yes' : 'NO'}; SameSite: ${c.sameSite ?? 'NOT SET'}; Path: ${c.path ?? '?'}.` : 'The line that sets the session cookie was not found.', how: 'Read from the source line that sets the cookie at build time. It is the code that sets it, not a captured response, because the scan does not log in.' });

    const routes: any[] = S.routes ?? [];
    const open = routes.filter((r) => !r.session && !r.serverPasscode && !r.deviceToken);
    const unexpected = open.filter((r) => !EXPECTED_PUBLIC.has(r.route));
    add({ id: 'routes', area: 'access', title: 'Which routes check for a session', status: unexpected.length ? 'finding' : 'ok', severity: unexpected.length ? 'high' : undefined, checked: 'Each API file: does it call the session check, the server passcode check or the device token check?', found: `${routes.length} API files. Checked in code: ${routes.filter((r) => r.session || r.serverPasscode || r.deviceToken).map((r) => r.route).join(', ')}. With no check: ${open.map((r) => r.route).join(', ') || 'none'}${unexpected.length ? '. UNEXPECTED: ' + unexpected.map((r) => r.route).join(', ') : ' (both are meant to be public: a health check and a status flag)'}.`, how: 'Text search of each API file for the guard calls at build time. A guard call present does not prove it covers every branch. The live probe below checks what an outsider actually gets.' });
    const lim = routes.filter((r) => ['/api/auth', '/api/setup'].includes(r.route));
    const noLim = lim.filter((r) => !r.attemptLimit);
    add({ id: 'ratelimit', area: 'access', title: 'Attempt limits on passcode paths', status: noLim.length ? 'finding' : 'ok', severity: noLim.length ? 'high' : undefined, checked: 'Does the login and setup code stop repeated wrong guesses?', found: noLim.length ? `No limit found in ${noLim.map((r) => r.route).join(', ')}.` : `A lockout response (429) is present in ${lim.map((r) => r.route).join(' and ')}. Other routes need a session first; they have no per-caller request limit of their own.`, how: 'Searched the code for the lockout response. The tests cover the lockout for setup, recovery and passcode change. It was not exercised against the live server.' });

    add({ id: 'hdr-config', area: 'headers', title: 'Security headers set in the project config', status: S.configuredHeaders > 0 ? 'ok' : 'finding', severity: S.configuredHeaders > 0 ? undefined : 'medium', checked: 'Whether vercel.json sets any response headers (CSP, HSTS, frame protection and so on)', found: S.configuredHeaders > 0 ? `${S.configuredHeaders} header rule(s) configured.` : 'No header rules are configured, so the site sends only what the platform adds by default.', how: 'Read vercel.json at build time. The live header checks below show what is really sent.', fix: S.configuredHeaders > 0 ? undefined : 'Add a headers block to vercel.json. Test the content security policy in a preview first so it does not break the app.' });
    const sp: any[] = S.source ?? [];
    const hits = sp.filter((s) => s.count > 0);
    add({ id: 'source', area: 'code', title: 'Risky code patterns', status: hits.length ? 'info' : 'ok', checked: 'Counts of HTML injection, eval, wildcard CORS and process-spawning code in src and api', found: hits.length ? hits.map((s) => `${s.label}: ${s.count} in ${s.files.join(', ')}`).join('; ') + '. A count is a place to look, not proof of a bug.' : 'None of the listed patterns appear.', how: 'Text search at build time. It finds only these patterns.' });
  }

  // ---- live checks ----
  const hostOk = !!opts.host && allowedHosts(opts.env).includes(opts.host.toLowerCase());
  const f: Fetcher | undefined = opts.fetchImpl ?? (typeof fetch === 'function' ? (fetch as any) : undefined);
  let live = false;
  if (!hostOk || !f) {
    add({ id: 'live', area: 'live', title: 'Live checks of the running site', status: 'not_checked', checked: 'Response headers and what an outsider gets from each route', found: !f ? 'No HTTP client is available in this environment.' : 'This host is not recognised as this deployment, so the scan did not call it.', how: 'The scan only calls the deployment it runs in (the Vercel host settings), never an address taken from the request.' });
  } else {
    const base = 'https://' + opts.host!.toLowerCase();
    const paths = ['/', ...((S.routes ?? []).map((r: any) => r.route) as string[])].filter((p, i, a) => a.indexOf(p) === i);
    const results = await Promise.all(paths.map(async (p) => [p, await probe(f, base + p)] as const));
    const map = new Map(results);
    const home: any = map.get('/');
    const blocked = results.every(([, r]: any) => !('error' in r) && (r.status === 401 || r.status === 403) && /sso|authentication required|vercel/i.test((r.headers.get('x-vercel-id') ?? '') + (r.headers.get('set-cookie') ?? '') + r.body.slice(0, 600)));
    if (!home || 'error' in home || blocked) {
      add({ id: 'live', area: 'live', title: 'Live checks of the running site', status: 'not_checked', checked: 'Response headers and what an outsider gets from each route', found: !home ? 'No response.' : 'error' in home ? 'The site did not answer: ' + home.error + '.' : 'The platform answered every request with an access wall (deployment protection), so the app itself was not reached.', how: 'A GET request to each page without credentials.' });
    } else {
      live = true;
      const hdr = (r: any, n: string) => ('headers' in r ? r.headers.get(n) : null);
      const api: any = map.get('/api/ping');
      for (const h of HEADERS) {
        const seenHome = hdr(home, h.name); const seenApi = api && !('error' in api) ? hdr(api, h.name) : null;
        const present = !!seenHome;
        add({ id: 'hdr-' + h.name, area: 'headers', title: h.label, status: present ? 'ok' : 'finding', severity: present ? undefined : h.severity, checked: `${h.label}: ${h.why}`, found: present ? `Present on the main page${seenApi ? ' and the API' : ''}: ${String(seenHome).slice(0, 120)}` : 'Missing on the main page' + (api && !('error' in api) && !seenApi ? ' and on the API.' : '.'), how: `GET ${opts.host}/ without credentials, reading the response headers.`, fix: present ? undefined : 'Add it in the deployment settings (vercel.json headers).' });
      }
      const framing = hdr(home, 'x-frame-options') || /frame-ancestors/i.test(hdr(home, 'content-security-policy') ?? '');
      add({ id: 'hdr-frame', area: 'headers', title: 'Clickjacking protection (X-Frame-Options or CSP frame-ancestors)', status: framing ? 'ok' : 'finding', severity: framing ? undefined : 'medium', checked: 'Whether another site can show this app inside a frame', found: framing ? 'A framing rule is present.' : 'No framing rule on the main page, so another site could embed the app in a frame.', how: 'GET / without credentials.', fix: framing ? undefined : 'Add X-Frame-Options: DENY or a CSP frame-ancestors rule.' });
      const leak = ['x-powered-by', 'server'].map((n) => [n, hdr(home, n)]).filter(([, v]) => v && /\d/.test(String(v)));
      add({ id: 'hdr-leak', area: 'headers', title: 'Server version disclosure', status: leak.length ? 'info' : 'ok', checked: 'Whether response headers reveal software versions', found: leak.length ? leak.map(([n, v]) => `${n}: ${v}`).join('; ') : 'No version numbers in server or x-powered-by.', how: 'GET / without credentials.' });

      const routes: any[] = S.routes ?? [];
      for (const rt of routes) {
        const r: any = map.get(rt.route); if (!r) continue;
        const guarded = rt.session || rt.serverPasscode || rt.deviceToken;
        const title = `Unauthenticated GET ${rt.route}`;
        if ('error' in r) { add({ id: 'probe-' + rt.route, area: 'live', title, status: 'not_checked', checked: 'What an outsider receives', found: 'No answer: ' + r.error + '.', how: 'GET without credentials.' }); continue; }
        let keys: string[] = []; try { const j = JSON.parse(r.body); if (j && typeof j === 'object') keys = Object.keys(j); } catch { /* not json */ }
        const secretKeys = keys.filter((k) => SECRETISH.test(k));
        if (BY_DESIGN_PUBLIC.has(rt.route)) {
          const note = rt.route === '/api/setup' && keys.includes('ownerName') ? ' The setup route returns the owner display name to anyone once an owner exists.' : '';
          add({ id: 'probe-' + rt.route, area: 'live', title, status: secretKeys.length ? 'finding' : note ? 'info' : 'ok', severity: secretKeys.length ? 'high' : undefined, checked: 'What an outsider receives from a route that is public by design', found: `HTTP ${r.status}${keys.length ? '; JSON field names: ' + keys.join(', ') : ''}.${note}${secretKeys.length ? ' Secret-looking field name: ' + secretKeys.join(', ') + '.' : ''}`, how: 'GET without credentials. Only the status and the field names are read, never the values.' });
        } else if (guarded) {
          const good = [401, 403, 405].includes(r.status);
          add({ id: 'probe-' + rt.route, area: 'live', title, status: good ? 'ok' : 'finding', severity: good ? undefined : 'high', checked: 'A protected route must not answer an outsider with data', found: `HTTP ${r.status}${r.status === 405 ? ' (wrong method refused before any data is touched)' : r.status === 401 ? ' (session required)' : ''}.`, how: 'GET without credentials. A 405 only shows that GET is refused; it does not prove a POST is protected. That part rests on the code check and the tests.' });
        }
      }
    }
  }

  const summary = { ok: 0, finding: 0, info: 0, not_checked: 0 }; for (const x of F) summary[x.status]++;
  return { ranAt: (opts.now ?? new Date()).toISOString(), environment: { host: opts.host, deployed: !!opts.env.VERCEL, liveChecks: live }, build: { generatedAt: S?.generatedAt ?? null, commit: S?.commit ?? null, onVercel: !!S?.onVercel }, findings: F, summary, limits: LIMITS };
}
