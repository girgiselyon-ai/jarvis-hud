import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studioBuild, parseOutline, parseTable, parseSlides } from '../api/_lib/studio';

test('outline, table and slide parsers', () => {
  const o = parseOutline('# T\n\nhello\nworld\n\n## S\n- a\n- b');
  assert.equal(o.title, 'T'); assert.deepEqual(o.blocks.map((b) => b.type), ['p', 'h2', 'ul']);
  assert.deepEqual(parseTable('a,"b,c"\n1,2'), [['a', 'b,c'], ['1', '2']]);
  assert.equal(parseSlides('# Deck\n## One\n- x\n## Two').slides.length, 2);
});
test('every kind builds, is not saved, and carries a hash', async () => {
  const src = '# Title\n\nParagraph مرحبا\n\n## Part\n- one\n- two';
  for (const kind of ['txt', 'md', 'pdf', 'docx', 'pptx']) { const r = await studioBuild({ kind, name: 'f', content: src }); assert.ok(r.ok, kind); if (r.ok) { assert.equal(r.state, 'GENERATED_NOT_SAVED'); assert.equal(r.sha256.length, 64); assert.ok(r.base64.length > 10); } }
  assert.ok((await studioBuild({ kind: 'csv', name: 'f', content: 'a,b\n=1,2' })).ok);
  assert.ok((await studioBuild({ kind: 'xlsx', name: 'f', content: 'a,b\n1,2' })).ok);
  assert.ok((await studioBuild({ kind: 'json', name: 'f', content: '{"a":1}' })).ok);
});
test('refuses bad type, bad name, bad json, oversized input', async () => {
  assert.equal((await studioBuild({ kind: 'exe', name: 'f', content: 'x' })).ok, false);
  assert.equal((await studioBuild({ kind: 'txt', name: '../f', content: 'x' })).ok, false);
  assert.equal((await studioBuild({ kind: 'json', name: 'f', content: '{' })).ok, false);
  assert.equal((await studioBuild({ kind: 'txt', name: 'f', content: 'x'.repeat(200_001) })).ok, false);
});
