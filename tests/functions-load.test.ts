import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

/**
 * Vercel bundles each api/*.ts file to CommonJS before running it. Code that
 * only works in ESM (import.meta at module scope) therefore throws at load and
 * the whole function answers 500 on every request, including a bare GET. That
 * is exactly how /api/companion went down on the live site on Nov 30.
 *
 * This test bundles and loads each function the same way, so that class of
 * failure shows up here instead of in production.
 */
const FUNCTIONS = ['companion', 'chat', 'status', 'tasks', 'memory', 'network', 'voice', 'webhook'];

test('every api function loads after being bundled to CommonJS like Vercel does', () => {
  for (const fn of FUNCTIONS) {
    const out = `/tmp/jarvis-load-${fn}.cjs`;
    execFileSync('node_modules/.bin/esbuild', [
      `api/${fn}.ts`, '--bundle', '--platform=node', '--format=cjs', '--target=node22',
      `--outfile=${out}`, '--loader:.ttf=file', '--log-level=error',
    ], { stdio: 'pipe' });
    let failure = '';
    try {
      execFileSync(process.execPath, ['-e', `require('${out}')`], { stdio: 'pipe' });
    } catch (e) {
      const err = e as { stderr?: Buffer; message?: string };
      failure = String(err.stderr ?? err.message ?? '').slice(0, 400);
    }
    rmSync(out, { force: true });
    assert.equal(failure, '', `${fn} must load as CommonJS: ${failure}`);
  }
});

test('no api module resolves a URL from import.meta at load time', () => {
  // A guarded, lazy resolver inside a function is fine; a module-scope
  // `new URL(..., import.meta.url)` is not.
  let bad = '';
  try {
    bad = execFileSync('grep', ['-rn', '^const .*import\\.meta', 'api/'], { encoding: 'utf8' }).trim();
  } catch {
    bad = ''; // grep exits 1 when nothing matches, which is the pass case
  }
  assert.equal(bad, '');
});
