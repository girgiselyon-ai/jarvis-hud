import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const COMPANION = new URL('../companion/jarvis-companion.mjs', import.meta.url).pathname;
const src = fs.readFileSync(COMPANION, 'utf8');

test('the device companion is valid JavaScript and its self-test runs without pairing', () => {
  execFileSync(process.execPath, ['--check', COMPANION], { stdio: 'pipe' });
  const out = execFileSync(process.execPath, [COMPANION, '--selftest'], { encoding: 'utf8', timeout: 60_000 });
  assert.match(out, /self-test/);
  assert.match(out, /Nothing was approved, queued or changed by this test/);
  assert.match(out, /OK {3}ping/);
  assert.match(out, /HIGH run_command/);
});

test('the self-test touches no high-risk handler: it only pings and reads system info', () => {
  const start = src.indexOf('// --selftest:');
  const end = src.indexOf('process.exit(0);', start);
  assert.ok(start > 0 && end > start);
  const block = src.slice(start, end);
  assert.ok(block.includes('HANDLERS.ping()'));
  assert.ok(block.includes('HANDLERS.system_info()'));
  for (const high of ['run_command', 'file_write', 'file_delete', 'open_app', 'input_type', 'input_key', 'mouse_click', 'clipboard_set']) {
    assert.ok(!new RegExp(`HANDLERS\\.${high}\\s*\\(`).test(block), `the self-test must not run ${high}`);
  }
});

test('every high-risk command the server knows is treated as high risk on the device', () => {
  const server = fs.readFileSync(new URL('../api/_lib/companion.ts', import.meta.url), 'utf8');
  const highOnServer = [...server.matchAll(/^\s{2}([a-z_]+):\s*\{\s*risk:\s*'high'/gm)].map((m) => m[1]);
  assert.ok(highOnServer.length >= 8, `expected the server whitelist to declare its high-risk commands, found ${highOnServer.length}`);
  const highOnDevice = [...(src.match(/const HIGH = new Set\(\[([^\]]+)\]\)/)![1].matchAll(/'([a-z_]+)'/g))].map((m) => m[1]);
  const missing = highOnServer.filter((t) => !highOnDevice.includes(t));
  assert.deepEqual(missing, [], `these are high risk on the server but not on the device: ${missing.join(', ')}`);
});

test('the device asks for a local confirmation on high-risk commands when asked to', () => {
  assert.match(src, /--local-confirm/);
  assert.match(src, /HIGH\.has\(/, 'the local confirm is driven by the same high-risk set');
});
