import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const catalog = JSON.parse(readFileSync(new URL('../src/data/catalog.json', import.meta.url), 'utf8'));
const baseline = JSON.parse(readFileSync(new URL('../src/data/catalog-baseline.json', import.meta.url), 'utf8'));
const ARABIC = /[\u0600-\u06FF]/;

test('nothing was lost in the rename: same catalogIds and the same instruction text', () => {
  assert.equal(catalog.length, 55);
  const ids = catalog.map((e: any) => e.catalogId);
  assert.equal(new Set(ids).size, 55, 'catalogIds must stay unique');
  assert.deepEqual([...ids].sort(), Object.keys(baseline.items).sort(), 'the set of catalogIds is unchanged');
  for (const e of catalog) {
    const hash = createHash('sha256').update(e.description).digest('hex');
    assert.equal(hash, baseline.items[e.catalogId], `description changed for ${e.catalogId}`);
  }
});

test('kinds and counts are unchanged: 41 skills, 11 plugins, 3 agents', () => {
  const by = (k: string) => catalog.filter((e: any) => e.kind === k).length;
  assert.equal(by('skill'), 41); assert.equal(by('plugin'), 11); assert.equal(by('agent'), 3);
});

test('every skill and agent carries a HUD name and a short English summary', () => {
  for (const e of catalog.filter((x: any) => x.kind === 'skill' || x.kind === 'agent')) {
    assert.match(e.name, /^(SKILL|ROLE|AGENT) [A-Z0-9 ]+$/, `bad name: ${e.name}`);
    assert.ok(typeof e.summary === 'string' && e.summary.trim().length >= 15, `missing summary: ${e.name}`);
    assert.ok(e.summary.length <= 120, `summary too long: ${e.name}`);
    assert.ok(!ARABIC.test(e.summary) && !ARABIC.test(e.name), `not English: ${e.name}`);
    assert.match(e.summary, /[a-z]/, `summary should read as a sentence: ${e.name}`);
  }
});

test('plugins keep their upstream names and every entry has a summary', () => {
  for (const e of catalog.filter((x: any) => x.kind === 'plugin')) assert.ok(!/^(SKILL|ROLE|AGENT) /.test(e.name), `plugin renamed: ${e.name}`);
  for (const e of catalog) assert.ok(typeof e.summary === 'string' && e.summary.length > 0, `no summary: ${e.catalogId}`);
});

test('names are unique across the whole library', () => {
  const names = catalog.map((e: any) => e.name);
  assert.equal(new Set(names).size, names.length);
});
