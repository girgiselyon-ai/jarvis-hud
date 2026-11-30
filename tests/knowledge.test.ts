import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkText, tokens } from '../api/_lib/knowledge.ts';
import { splitParts } from '../src/lib/knowledge.ts';

test('splitParts keeps every character and respects the size', () => {
  const t = Array.from({ length: 400 }, (_, i) => `Paragraph ${i} about topic ${i % 7}. `.repeat(3)).join('\n\n');
  const ps = splitParts(t, 5000);
  assert.equal(ps.join(''), t);
  assert.ok(ps.every((p) => p.length <= 5000));
});
test('chunkText covers the whole part without gaps', () => {
  const t = 'Sentence number one is here. '.repeat(500);
  const cs = chunkText(t);
  let pos = 0;
  for (const c of cs) { assert.equal(c.off, pos); assert.ok(c.len <= 2500); pos += c.len; }
  assert.equal(pos, t.length);
});
test('tokens handles Arabic prefix and drops stop words', () => {
  assert.deepEqual(tokens('The quick fox'), ['quick', 'fox']);
  assert.ok(tokens('الكتاب الجديد').includes('كتاب'));
});
