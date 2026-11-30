import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanImages, withImages } from '../api/chat.ts';

const ok = 'A'.repeat(200);
test('cleanImages keeps only safe jpeg/png/webp base64, max 4', () => {
  assert.equal(cleanImages([{ mime: 'image/jpeg', data: ok }, { mime: 'image/svg+xml', data: ok }, { mime: 'image/png', data: 'not base64!!' }, { mime: 'image/webp', data: ok }]).length, 2);
  assert.equal(cleanImages(Array(12).fill({ mime: 'image/png', data: ok })).length, 8);
  assert.equal(cleanImages('x').length, 0);
});
test('withImages adds parts to the last user message and warns about untrusted text', () => {
  const m: any = withImages([{ role: 'system', content: 's' }, { role: 'user', content: 'what is this?' }], [{ mime: 'image/jpeg', data: ok }]);
  assert.equal(m[1].content[1].type, 'image_url');
  assert.match(m[1].content[0].text, /untrusted/);
  assert.equal(withImages([{ role: 'user', content: 'x' }], [])[0].content, 'x');
});
