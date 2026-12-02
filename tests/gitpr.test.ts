import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { cleanFiles, ghDecide, ghPropose, ghSaveRepos } from '../api/_lib/gitpr.ts';

const files = [{ path: 'src/a.ts', content: 'export const a = 1;' }];
test('paths: workflows, .git, .env, traversal are refused', () => {
  for (const p of ['.github/workflows/x.yml', '../x', '/etc/x', '.env', 'a/.env.local', 'node_modules/x/i.js', '.git/config']) assert.equal(cleanFiles([{ path: p, content: 'x' }]).ok, false, p);
  assert.equal(cleanFiles(files).ok, true);
});
test('proposal needs an allowed repo, DLP clean, and the exact hash', async () => {
  delete process.env.GITHUB_PR_TOKEN;
  const db = fakeDb();
  assert.equal((await ghPropose(db, 'me/app', 'Add a', '', files, 'model')).ok, false);
  assert.equal((await ghSaveRepos(db, ['me/app', 'bad repo'])).ok, false);
  assert.equal((await ghSaveRepos(db, ['me/app'])).ok, true);
  assert.equal((await ghPropose(db, 'me/app', 'Add a', '', [{ path: 'k.txt', content: 'key sk-abcdefghijklmnopqrstuvwxyz123456' }], 'model')).ok, false);
  const p: any = await ghPropose(db, 'me/app', 'Add a', 'why', files, 'model');
  assert.equal(p.ok, true);
  assert.equal((await ghDecide(db, p.id, true, 'wrong')).ok, false);
  const d: any = await ghDecide(db, p.id, true, p.hash);
  assert.equal(d.ok, true);
  assert.match(d.result, /Not connected/); // no token: the approval fails honestly, nothing is simulated
  const row: any = await db.collection('gh_actions').findOne({ _id: p.id });
  assert.equal(row.status, 'failed');
  const audits = (await db.collection('net_audit').find({}).toArray()).map((x: any) => x.type);
  assert.ok(audits.includes('gh_pr_failed')); assert.ok(!audits.includes('gh_pr_mock'));
});
test('live path opens a branch and a PR, never merges', async () => {
  process.env.GITHUB_PR_TOKEN = 't';
  const db = fakeDb();
  await ghSaveRepos(db, ['me/app']);
  const p: any = await ghPropose(db, 'me/app', 'Add a', 'why', files, 'user');
  const calls: string[] = [];
  const f = async (url: string, init: any = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url.replace('https://api.github.com/repos/me/app', '')}`);
    const ok = (o: any) => ({ ok: true, status: 200, json: async () => o });
    if (url.endsWith('/repos/me/app')) return ok({ default_branch: 'main' });
    if (url.includes('/git/ref/heads/main')) return ok({ object: { sha: 'abc' } });
    if (url.endsWith('/git/refs')) return ok({});
    if (url.includes('/contents/') && !init.method) return { ok: false, status: 404, json: async () => ({}) };
    if (url.includes('/contents/')) return ok({});
    return ok({ html_url: 'https://github.com/me/app/pull/1' });
  };
  const d: any = await ghDecide(db, p.id, true, p.hash, f as any);
  delete process.env.GITHUB_PR_TOKEN;
  assert.equal(d.ok, true);
  assert.equal(d.url, 'https://github.com/me/app/pull/1');
  assert.ok(calls.some((c) => c.startsWith('POST /pulls')));
  assert.ok(!calls.some((c) => /merge/.test(c)));
});
