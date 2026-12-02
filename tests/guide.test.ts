import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS } from '../src/lib/guide.ts';

const arabic = /[\u0600-\u06FF]/;

test('guide ids are unique and every section is searchable', () => {
  const ids = SECTIONS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of SECTIONS) {
    assert.ok(s.id.trim().length > 2, 'id');
    assert.ok(s.title.trim().length > 5, s.id + ' title');
    assert.ok(s.tags.trim().split(/\s+/).length >= 3, s.id + ' tags');
  }
});

test('every section explains itself in at least two full lines, in English', () => {
  for (const s of SECTIONS) {
    assert.ok(s.lines.length >= 2, s.id + ' needs two lines');
    for (const line of s.lines) {
      assert.ok(line.trim().length > 20, s.id + ' line too short');
      assert.equal(arabic.test(line), false, s.id + ' must be English only');
    }
  }
});

test('the guide covers the layout, accounts and usage screens that exist now', () => {
  const ids = new Set(SECTIONS.map((s) => s.id));
  for (const id of ['layout', 'accounts', 'usage']) assert.ok(ids.has(id), 'missing section ' + id);
  const all = SECTIONS.flatMap((s) => s.lines).join(' ');
  assert.match(all, /left menu/);
  assert.match(all, /one main brain per user/i);
});

test('the guide says plainly which parts are not built yet', () => {
  const all = SECTIONS.flatMap((s) => s.lines).join(' ');
  assert.match(all, /not built yet/i);
  assert.match(all, /UNKNOWN, not zero/);
});
