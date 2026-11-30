import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExport, csvCell, safeName } from '../api/_lib/exporters';

test('file names are flat and safe', () => {
  assert.equal(safeName('report', 'md'), 'report.md');
  assert.equal(safeName('report.md', 'md'), 'report.md');
  for (const bad of ['../x', 'a/b', 'a\\b', '.hidden', 'a..b', '', 'x'.repeat(81), 'a\u0000b', 'a:b']) assert.equal(safeName(bad, 'txt'), null, bad);
});
test('csv escapes quotes, commas, newlines and formula starts', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('@x'), "'@x");
  assert.equal(csvCell('-1+2'), "'-1+2");
  assert.equal(csvCell(null), '');
});
test('csv export validates and reports the formula note', async () => {
  const r = await buildExport('csv', 'sheet', [['name', 'v'], ['=1+1', 'ok']]);
  assert.ok(r.ok);
  if (r.ok) { assert.match(new TextDecoder().decode(r.bytes), /'=1\+1/); assert.equal(r.name, 'sheet.csv'); assert.equal(r.sha256.length, 64); assert.ok(r.note); }
  assert.equal((await buildExport('csv', 'x', [])).ok, false);
});
test('json export accepts objects or a JSON string and refuses bad JSON', async () => {
  assert.ok((await buildExport('json', 'a', { k: 1 })).ok);
  assert.ok((await buildExport('json', 'a', '{"k":1}')).ok);
  assert.equal((await buildExport('json', 'a', '{bad')).ok, false);
});
test('text export refuses empty content and oversize, keeps Arabic intact', async () => {
  assert.equal((await buildExport('txt', 'a', '  ')).ok, false);
  assert.equal((await buildExport('md', 'a', 'x'.repeat(2_000_001))).ok, false);
  const r = await buildExport('md', 'ar', 'مرحبا JARVIS');
  assert.ok(r.ok && new TextDecoder().decode(r.bytes) === 'مرحبا JARVIS');
});
