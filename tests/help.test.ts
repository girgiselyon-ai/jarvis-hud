import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAB_HELP } from '../src/lib/help.ts';
import { DESTS } from '../src/lib/nav.ts';

const arabic = /[\u0600-\u06FF]/;

test('every section in the sidebar has its own HOW TO USE entry', () => {
  const missing: string[] = [];
  for (const d of DESTS) for (const s of d.sections) if (!TAB_HELP[s.id]) missing.push(s.id);
  assert.deepEqual(missing, []);
});

test('no HOW TO USE entry is left over from a section that no longer exists', () => {
  const live = new Set(DESTS.flatMap((d) => d.sections.map((s) => s.id)).concat(['chat']));
  const orphans = Object.keys(TAB_HELP).filter((k) => !live.has(k));
  assert.deepEqual(orphans, []);
});

test('every entry has a title, a one-line purpose and at least two steps, all in English', () => {
  for (const [id, h] of Object.entries(TAB_HELP)) {
    assert.ok(h.title.trim().length > 2, id + ' title');
    assert.ok(h.what.trim().length > 10, id + ' what');
    assert.ok(h.steps.length >= 2, id + ' steps');
    const text = [h.title, h.what, ...h.steps, h.note ?? ''].join(' ');
    assert.equal(arabic.test(text), false, id + ' must be English only');
  }
});

test('the unfinished sections say they are planned instead of implying live access', () => {
  assert.match(TAB_HELP.access.note ?? '', /PLANNED/);
  assert.match(TAB_HELP.usage.note ?? '', /provider only/);
  assert.match(TAB_HELP.helpers.note ?? '', /Draft/i);
});
