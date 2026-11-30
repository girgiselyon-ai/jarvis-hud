// Defensive knowledge base, written in our own words. It explains how attacks usually unfold so we know what to protect and check.
// It contains no exploit steps and no tool instructions, and JARVIS has no feature that attacks anything.
export interface Stage { id: string; name: string; idea: string; looksLike: string; jarvis: string[] }
export const CHAIN: Stage[] = [
  { id: 'recon', name: '1. Looking around', idea: 'Someone learns what exists before touching it: which pages, routes and software versions are visible.', looksLike: 'Many requests to odd paths, probes of /api routes, reading error messages and headers.', jarvis: ['Keep error messages short and free of file paths or versions.', 'Hide version headers. Public routes (ping, status) should return only what they must.', 'Do not list real names, keys or counts on routes anyone can open.'] },
  { id: 'access', name: '2. Getting in', idea: 'The usual doors are guessed or stolen passcodes, a forgotten unprotected route, or a flaw in a package we depend on.', looksLike: 'Repeated wrong passcodes, requests to protected routes with no session, a known-vulnerable package.', jarvis: ['Every non-public route must check the session first. The scan lists which ones do.', 'Wrong guesses lock out (5 tries per 10 minutes on setup, recovery and passcode change).', 'Keep packages updated. Run the scan after each build and read the audit finding.'] },
  { id: 'creds', name: '3. Taking credentials', idea: 'Passwords, keys and session cookies are the real prize. They are taken from leaked code, logs, phishing pages or injected script.', looksLike: 'A key inside a downloaded file, a cookie readable by script, a key printed to a log.', jarvis: ['Keys live only in server settings, never in client code. The scan searches the built client for them.', 'Session cookie: HttpOnly, Secure, SameSite=Strict, so script cannot read it and other sites cannot send it.', 'Never paste a secret in chat. Rotate any key you think leaked.'] },
  { id: 'escalate', name: '4. Gaining more power', idea: 'With a small foothold, the attacker looks for actions that need less checking than they should: admin actions, approvals, other users data.', looksLike: 'A normal account calling an owner-only action, or an approval step that can be skipped.', jarvis: ['One owner per instance. Owner-only actions check the owner on the server, not in the browser.', 'Anything that writes, deletes, sends or spends needs an approval of the exact payload.', 'Do not trust a flag sent by the browser to decide permission.'] },
  { id: 'persist', name: '5. Staying in', idea: 'The attacker leaves a way back: a new device, a saved token, a changed recovery method or a scheduled job.', looksLike: 'A device you do not recognise, a recovery code changed, a routine you did not make.', jarvis: ['Review Devices and revoke any you do not know.', 'Recovery code rotates on use. Changing the passcode needs the old one and is rate limited.', 'Check Tasks & Routines and Activity for entries you did not create.'] },
  { id: 'exfil', name: '6. Taking data out', idea: 'Data leaves quietly: through an allowed connection, a share link or an assistant that is tricked into sending it.', looksLike: 'Large or unusual reads, new share links, outbound calls to unknown addresses.', jarvis: ['Sharing and sending are approval-gated.', 'Treat text from web pages, files and emails as data, never as instructions.', 'Limit what each provider and tool can reach.'] },
  { id: 'cover', name: '7. Hiding it', idea: 'Logs are deleted or edited so nobody notices.', looksLike: 'Gaps in the activity log, missing audit entries.', jarvis: ['Keep the audit trail append-only for normal use.', 'Deletion needs approval of the exact item.', 'Look at Activity regularly. A gap is a signal.'] },
];
export const AREAS: Array<{ area: string; check: string[] }> = [
  { area: 'Login and session', check: ['Cookie flags are HttpOnly, Secure and SameSite.', 'Failed attempts are limited and the limit is tested.', 'Logout and passcode change end old sessions.'] },
  { area: 'API routes', check: ['Each route checks the session before doing anything.', 'Wrong HTTP methods are refused.', 'Responses never include keys, tokens or other peoples data.', 'Input is checked for type and size.'] },
  { area: 'Client code', check: ['No keys or tokens in the built files.', 'No raw HTML insertion of text that came from outside.', 'Browser storage holds only what is safe to lose (a session token, settings).'] },
  { area: 'Dependencies', check: ['Run an audit every build and read it.', 'Update packages with known vulnerabilities, then test.', 'Prefer fewer packages.'] },
  { area: 'Deployment', check: ['Security headers are set.', 'Secrets are server settings, not in the repository.', 'Production deploys are deliberate, not accidental.'] },
  { area: 'Assistant behaviour', check: ['External text cannot grant approval.', 'Risky actions show the exact payload first.', 'Tools run with the least access they need.'] },
];
export interface CheckItem { id: string; text: string; auto?: string }
export const CHECKLIST: CheckItem[] = [
  { id: 'hdr', text: 'Set security headers (HSTS, CSP, X-Content-Type-Options, frame protection, Referrer-Policy, Permissions-Policy).', auto: 'headers' },
  { id: 'audit', text: 'Update packages that have known vulnerabilities and rebuild.', auto: 'audit' },
  { id: 'bundle', text: 'Confirm no secret appears in the browser bundle after every build.', auto: 'bundle' },
  { id: 'cookie', text: 'Keep session cookie flags HttpOnly, Secure, SameSite.', auto: 'cookie' },
  { id: 'routes', text: 'Make sure every non-public route needs a session.', auto: 'routes' },
  { id: 'rate', text: 'Keep attempt limits on passcode paths.', auto: 'ratelimit' },
  { id: 'rotate', text: 'Rotate any provider key that may have been exposed.' },
  { id: 'devices', text: 'Review connected devices and revoke unknown ones.' },
  { id: 'backup', text: 'Keep a recent backup and know how to restore it.' },
  { id: 'twofa', text: 'Turn on two-step sign-in on the Google, GitHub and Vercel accounts.' },
  { id: 'approve', text: 'Read every approval for the exact payload before saying yes.' },
];
