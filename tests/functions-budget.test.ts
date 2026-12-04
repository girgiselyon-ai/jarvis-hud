import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Vercel counts every file directly under api/ as one Serverless Function, and the Hobby plan allows 12 per
 * deployment. A thirteenth function fails the whole production build ("No more than 12 Serverless Functions can be
 * added to a Deployment on the Hobby plan"), which is exactly how the 450bfff deploy failed. This test counts the
 * functions the way Vercel does and fails before a push, not after a build.
 */
const API = new URL('../api/', import.meta.url).pathname;

const functions = (): string[] =>
  fs.readdirSync(API).filter((f) => f.endsWith('.ts') && fs.statSync(path.join(API, f)).isFile()).map((f) => f.replace(/\.ts$/, '')).sort();

const HOBBY_LIMIT = 12;

test('the deployment stays at or under the Hobby plan function limit', () => {
  const fns = functions();
  assert.ok(fns.length <= HOBBY_LIMIT, `${fns.length} serverless functions: ${fns.join(', ')}. Vercel's Hobby plan allows ${HOBBY_LIMIT}.`);
});

test('the function list is exactly what we expect, so a new endpoint is a deliberate decision', () => {
  assert.deepEqual(functions(), ['auth', 'chat', 'companion', 'dispatch', 'memory', 'network', 'ping', 'setup', 'status', 'tasks', 'voice', 'webhook']);
});

test('voice keeps both of its old paths through rewrites, so the browser is unchanged', () => {
  const conf = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rewrites: Array<{ source: string; destination: string }> = conf.rewrites ?? [];
  const byPath = (p: string) => rewrites.find((r) => r.source === p)?.destination ?? '';
  assert.equal(byPath('/api/stt'), '/api/voice?mode=stt');
  assert.equal(byPath('/api/tts'), '/api/voice?mode=tts');
  const voice = fs.readFileSync(new URL('../api/voice.ts', import.meta.url), 'utf8');
  assert.ok(voice.includes("=== 'stt'") && voice.includes("=== 'tts'"), 'voice dispatches on the mode');
  assert.ok(/unknown voice mode/.test(voice), 'an unknown mode is refused, not guessed');
});

test('every /api path the app calls resolves to a function or a rewrite', () => {
  const conf = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rewritten = new Set((conf.rewrites ?? []).map((r: { source: string }) => r.source));
  const srcDir = new URL('../src/', import.meta.url).pathname;
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const used = new Set<string>();
  for (const file of walk(srcDir)) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\/api\/([a-z0-9-]+)/g)) used.add(m[1]);
  }
  const fns = new Set(functions());
  const missing = [...used].filter((n) => !fns.has(n) && !rewritten.has(`/api/${n}`));
  assert.deepEqual(missing, [], `these paths have no function and no rewrite: ${missing.join(', ')}`);
});
