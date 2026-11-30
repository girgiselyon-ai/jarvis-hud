import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A source-level guard, not a click test: every call that deletes or revokes
 * something a person owns must sit behind a confirmation on the same line.
 * The check is deliberately blunt so it is easy to read and hard to fool.
 */
const DIR = join(process.cwd(), 'src/components');
const DESTRUCTIVE = [
  'artifact_delete', 'drive_delete', 'routine_delete', 'mcp_remove', 'agent_delete',
  'registry_remove', 'deleteFactById', 'forgetFact', "action: 'revoke'", 'removeItem(',
];

const lines = () => readdirSync(DIR).filter((f) => f.endsWith('.tsx'))
  .flatMap((f) => readFileSync(join(DIR, f), 'utf8').split('\n').map((l, i) => ({ f, n: i + 1, l })));

test('every destructive call in a component asks for confirmation first', () => {
  const unguarded = lines()
    .filter((x) => x.l.includes('onClick'))
    .filter((x) => DESTRUCTIVE.some((d) => x.l.includes(d)))
    .filter((x) => !/confirm\(|sure ===|setSure\(|deleteId/.test(x.l))
    .map((x) => `${x.f}:${x.n}`);
  assert.deepEqual(unguarded, []);
});

test('the two-step SURE? pattern is still used where a confirm dialog is not', () => {
  const src = lines().map((x) => x.l).join('\n');
  assert.match(src, /SURE\? DELETE/);
  assert.match(src, /SURE\? TRASH/);
});

test('deleting a memory fact, a page, a routine, a tool server or a device says what it costs', () => {
  const src = lines().map((x) => x.l).join('\n');
  assert.match(src, /cannot be restored/);
  assert.match(src, /past runs stay in ACTIVITY/);
  assert.match(src, /paired again with a new code/);
  assert.match(src, /stops seeing its tools/);
});
