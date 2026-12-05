import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a boot that fails says so, and the guard runs before the bundle', () => {
  const html = read('index.html');
  const guardAt = html.indexOf('/boot-guard.js');
  const bundleAt = html.indexOf('/src/main.tsx');
  assert.ok(guardAt > 0, 'the guard is in the page');
  assert.ok(guardAt < bundleAt, 'it is loaded before the bundle, so it can report a bundle that never ran');
  const guardTag = html.slice(guardAt - 20, html.indexOf('</script>', guardAt));
  assert.ok(guardTag.includes('<script src="/boot-guard.js"'), 'the guard tag is there');
  assert.ok(!guardTag.includes('type="module"'), 'it is a plain script, not part of the bundle it watches');
  const guard = read('public/boot-guard.js');
  assert.ok(guard.includes("addEventListener('error'"), 'it listens for the errors a failed chunk throws');
  assert.ok(guard.includes('root.children.length'), 'it only speaks when the app really did not mount');
  assert.ok(guard.includes('RELOAD'), 'and it offers the one action that fixes a stale page');
  assert.ok(guard.includes("url.pathname.indexOf('/assets/') === 0"), 'only our own bundle may trigger the self-reload');
  assert.ok(guard.includes('jarvisChunkReloadAt') && guard.includes('< 30000'), 'and never twice in a row, so a broken build cannot loop');
  assert.ok(!/googletagmanager[\s\S]{0,40}reloadOnce/.test(guard), 'a blocked third-party tag never reloads the page');
  const main = read('src/main.tsx');
  assert.ok(main.includes('__jarvisBooted = true'), 'the app tells the guard it started');
});
