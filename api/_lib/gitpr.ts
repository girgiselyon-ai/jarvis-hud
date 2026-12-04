import crypto from 'node:crypto';
import { dlp } from './gateway.js';
import { canon } from './companion.js';
import { brainAudit } from './brain.js';

type Doc = Record<string, any>;
type Fetch = (url: string, init?: any) => Promise<any>;

/** Pull requests to an allowlisted repository. The model can only PROPOSE. The user approves the exact hash of the full payload.
 *  JARVIS opens a branch and a PR. It never merges, never touches the default branch, never writes workflow files.
 *  The token lives in a server variable (GITHUB_PR_TOKEN), is never returned, and without it everything runs as MOCK. */
const REPO = /^[A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,100}$/;
const PATH = /^[A-Za-z0-9_.\-/]{1,120}$/;
const PENDING_MIN = 30;
const MAX_FILES = 10;
const MAX_FILE = 100_000;

export const ghHash = (id: string, repo: string, title: string, body: string, files: Array<{ path: string; content: string }>): string =>
  crypto.createHash('sha256').update(canon({ id, repo, title, body, files })).digest('hex');

export async function ghConf(db: any): Promise<Doc> {
  const c: Doc | null = await db.collection('gh_conf').findOne({ _id: 'main' });
  return { repos: c?.repos ?? [], keyed: !!process.env.GITHUB_PR_TOKEN, mode: process.env.GITHUB_PR_TOKEN ? 'LIVE' : 'OFF' };
}

export async function ghSaveRepos(db: any, input: unknown): Promise<Doc> {
  const list = Array.isArray(input) ? input.map((x) => String(x).trim()).filter(Boolean) : [];
  if (list.length > 10) return { ok: false, error: 'at most 10 repositories' };
  for (const r of list) if (!REPO.test(r)) return { ok: false, error: `"${r.slice(0, 40)}" is not owner/name` };
  const repos = [...new Set(list)];
  await db.collection('gh_conf').updateOne({ _id: 'main' }, { $set: { repos } }, { upsert: true });
  await brainAudit(db, 'gh_repos_saved', '-', repos.join(', ') || '(none)');
  return { ok: true, repos };
}

export function cleanFiles(raw: unknown): { ok: true; files: Array<{ path: string; content: string }> } | { ok: false; error: string } {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_FILES) return { ok: false, error: `1 to ${MAX_FILES} files` };
  const files: Array<{ path: string; content: string }> = [];
  for (const f of raw) {
    const path = typeof f?.path === 'string' ? f.path.trim() : '';
    const content = typeof f?.content === 'string' ? f.content : null;
    if (!PATH.test(path) || path.startsWith('/') || path.includes('..') || path.includes('//')) return { ok: false, error: `bad path "${path.slice(0, 40)}"` };
    const low = path.toLowerCase();
    if (low.startsWith('.github/') || low.startsWith('.git/') || low === '.gitmodules' || low.includes('node_modules/') || /(^|\/)\.env/.test(low)) return { ok: false, error: `path "${path}" is not allowed (workflows, .git, .env and node_modules are off limits)` };
    if (content === null || content.length > MAX_FILE) return { ok: false, error: `"${path}" needs text content up to 100 KB` };
    if (files.some((x) => x.path === path)) return { ok: false, error: `duplicate path "${path}"` };
    files.push({ path, content });
  }
  return { ok: true, files };
}

export async function ghPropose(db: any, repoRaw: unknown, titleRaw: unknown, bodyRaw: unknown, filesRaw: unknown, source: 'user' | 'model'): Promise<Doc> {
  const repo = String(repoRaw ?? '').trim();
  const conf = await ghConf(db);
  if (!REPO.test(repo) || !conf.repos.includes(repo)) return { ok: false, error: `"${repo.slice(0, 60)}" is not on the allowed repository list (${conf.repos.length ? conf.repos.join(', ') : 'list is empty'}). Add it in the PULL REQUESTS panel first.` };
  const title = String(titleRaw ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const body = String(bodyRaw ?? '').slice(0, 4000);
  if (title.length < 3) return { ok: false, error: 'title is too short' };
  const cf = cleanFiles(filesRaw);
  if (!cf.ok) return cf;
  const f = dlp(`${title}\n${body}\n${cf.files.map((x) => `${x.path}\n${x.content}`).join('\n')}`);
  if (!f.clean) return { ok: false, error: `blocked by DLP (${f.findings.join(', ')})` };
  const col = db.collection('gh_actions');
  for (const o of await col.find({ status: 'pending_approval' }).toArray()) if (Date.now() - new Date(o.createdAt).getTime() > PENDING_MIN * 60_000) await col.updateOne({ _id: o._id }, { $set: { status: 'expired' } });
  const pend: Doc[] = await col.find({ status: 'pending_approval' }).toArray();
  if (pend.length >= 5) return { ok: false, error: 'too many proposals waiting, decide on some first' };
  if (source === 'model' && pend.filter((x) => x.source === 'model').length >= 2) return { ok: false, error: 'JARVIS already has 2 pull request proposals waiting' };
  const id = 'gh-' + crypto.randomBytes(6).toString('hex');
  const hash = ghHash(id, repo, title, body, cf.files);
  await col.insertOne({ _id: id, repo, title, body, files: cf.files, hash, status: 'pending_approval', source, createdAt: new Date().toISOString() });
  await brainAudit(db, 'gh_pr_proposed', id, `${repo}: ${title.slice(0, 60)} (${cf.files.length} files, by ${source})`);
  return { ok: true, id, hash };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'change';

async function openPr(a: Doc, token: string, f: Fetch): Promise<{ ok: boolean; result: string; url?: string; apiUrl?: string; branch?: string }> {
  const h = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'jarvis-hud' };
  const api = `https://api.github.com/repos/${a.repo}`;
  const j = async (r: any): Promise<Doc> => (await r.json().catch(() => ({}))) as Doc;
  const repo = await f(api, { headers: h });
  if (!repo.ok) return { ok: false, result: `GitHub said ${repo.status} reading the repository (token missing access?)` };
  const base = String((await j(repo)).default_branch ?? 'main');
  const ref = await f(`${api}/git/ref/heads/${encodeURIComponent(base)}`, { headers: h });
  const sha = (await j(ref)).object?.sha;
  if (!ref.ok || !sha) return { ok: false, result: `GitHub said ${ref.status} reading ${base}` };
  // One isolated branch per run, tagged with the run id, so two runs never share a branch and the review
  // happens on a branch that carries nothing else.
  const branch = `jarvis/run-${String(a._id).slice(-4)}-${slug(a.title)}`;
  const mk = await f(`${api}/git/refs`, { method: 'POST', headers: h, body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }) });
  if (!mk.ok) return { ok: false, result: `GitHub said ${mk.status} creating the branch` };
  for (const file of a.files as Array<{ path: string; content: string }>) {
    const url = `${api}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}`;
    const ex = await f(`${url}?ref=${encodeURIComponent(branch)}`, { headers: h });
    const prev = ex.ok ? (await j(ex)).sha : undefined;
    const put = await f(url, { method: 'PUT', headers: h, body: JSON.stringify({ message: `JARVIS: ${a.title}`.slice(0, 200), content: Buffer.from(file.content, 'utf8').toString('base64'), branch, ...(prev ? { sha: prev } : {}) }) });
    if (!put.ok) return { ok: false, result: `GitHub said ${put.status} writing ${file.path} (branch ${branch} was created, nothing merged)` };
  }
  const pr = await f(`${api}/pulls`, { method: 'POST', headers: h, body: JSON.stringify({ title: a.title, head: branch, base, body: `${a.body}\n\n---\nOpened by JARVIS after the owner approved payload hash ${String(a.hash).slice(0, 12)}. Review and merge yourself.`.slice(0, 5000) }) });
  const pj = await j(pr);
  return pr.ok
    ? { ok: true, result: `pull request opened on ${a.repo} (branch ${branch}, not merged, waiting for your review)`, url: String(pj.html_url ?? ''), apiUrl: String(pj.url ?? ''), branch }
    : { ok: false, result: `GitHub said ${pr.status} opening the pull request (branch ${branch} exists)` };
}

export async function ghDecide(db: any, id: string, approve: boolean, hash: string, f: Fetch = fetch as any): Promise<Doc> {
  const col = db.collection('gh_actions');
  const a: Doc | null = await col.findOne({ _id: id });
  if (!a || a.status !== 'pending_approval') return { ok: false, error: 'proposal is not waiting for approval' };
  if (Date.now() - new Date(a.createdAt).getTime() > PENDING_MIN * 60_000) { await col.updateOne({ _id: id }, { $set: { status: 'expired' } }); return { ok: false, error: 'this proposal expired, ask again' }; }
  if (!approve) { await col.updateOne({ _id: id }, { $set: { status: 'rejected' } }); await brainAudit(db, 'gh_pr_rejected', id, a.repo); return { ok: true }; }
  if (!a.hash || hash !== a.hash || ghHash(id, a.repo, a.title, a.body, a.files) !== a.hash) return { ok: false, error: 'approval must carry the hash of the exact payload shown' };
  const conf = await ghConf(db);
  if (!conf.repos.includes(a.repo)) return { ok: false, error: 'repository is no longer on the allowed list' };
  await brainAudit(db, 'gh_pr_approved', id, `${a.repo} hash ${a.hash.slice(0, 12)}`);
  const token = process.env.GITHUB_PR_TOKEN;
  let r: { ok: boolean; result: string; url?: string; apiUrl?: string; branch?: string };
  if (!token) r = { ok: false, result: 'Not connected: there is no GitHub token on the server, so nothing was sent. Add the key and approve again.' };
  else { try { r = await openPr(a, token, f); } catch { r = { ok: false, result: 'GitHub was unreachable' }; } }
  await col.updateOne(
    { _id: id },
    { $set: { status: r.ok ? 'done' : 'failed', result: r.result.slice(0, 300), url: r.url ?? null, apiUrl: r.apiUrl ?? null, branch: r.branch ?? null, review: r.ok ? 'awaiting review' : null, finishedAt: new Date().toISOString() } },
  );
  await brainAudit(db, r.ok ? 'gh_pr_done' : 'gh_pr_failed', id, r.result.slice(0, 120));
  return { ok: true, result: r.result, url: r.url ?? null };
}

export async function ghList(db: any): Promise<Doc> {
  const rows: Doc[] = await db.collection('gh_actions').find({}).sort({ createdAt: -1 }).limit(10).toArray();
  return { ...(await ghConf(db)), proposals: rows.map((x) => ({ id: x._id, repo: x.repo, title: x.title, body: x.body, files: x.files, hash: x.hash, status: x.status, source: x.source, createdAt: x.createdAt, result: x.result ?? null, url: x.url ?? null, branch: x.branch ?? null, review: x.review ?? (x.status === 'done' ? 'awaiting review' : null) })) };
}

/** Read the real state of an opened pull request. JARVIS never merges: this only reports whether the owner has
 *  reviewed and merged it, so a run is never called landed on its own word. */
export async function ghReview(db: any, id: string, f: Fetch = fetch as any): Promise<Doc> {
  const col = db.collection('gh_actions');
  const a: Doc | null = await col.findOne({ _id: id });
  if (!a) return { ok: false, error: 'no such proposal' };
  if (!a.apiUrl) return { ok: false, error: 'this proposal has no pull request yet' };
  const token = process.env.GITHUB_PR_TOKEN;
  if (!token) return { ok: false, error: 'Not connected: there is no GitHub token on the server, so the state could not be read.' };
  let state = '';
  let merged = false;
  try {
    const r = await f(String(a.apiUrl), { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'jarvis-hud' } });
    const j = (await r.json().catch(() => ({}))) as Doc;
    if (!r.ok) return { ok: false, error: `GitHub said ${r.status} reading the pull request` };
    state = String(j.state ?? '');
    merged = j.merged === true;
  } catch {
    return { ok: false, error: 'GitHub was unreachable' };
  }
  const review = merged ? 'merged by you' : state === 'closed' ? 'closed without merging' : state === 'open' ? 'awaiting review' : 'unknown';
  await col.updateOne({ _id: id }, { $set: { review, reviewedAt: new Date().toISOString() } });
  await brainAudit(db, 'gh_pr_review', id, `${a.repo}: ${review}`);
  return { ok: true, review, merged, url: a.url ?? null };
}
