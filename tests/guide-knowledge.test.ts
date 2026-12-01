import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { knowSearch } from '../api/_lib/knowledge.ts';

test('knowledge_search answers about JARVIS itself from the built-in guide', async () => {
  const db = fakeDb(); // no user knowledge docs at all
  const r = await knowSearch(db, 'kill switch approvals permissions');
  assert.equal(r.ok, true);
  const guide = r.results.filter((x: any) => x.docId === 'jarvis-guide');
  assert.ok(guide.length >= 1, 'guide hit returned with empty knowledge');
  assert.match(guide[0].doc, /JARVIS GUIDE/);
  assert.ok(guide[0].text.length > 40, 'guide text included');
});

test('guide hits are skipped when the query has nothing to do with JARVIS', async () => {
  const db = fakeDb();
  const r = await knowSearch(db, 'zzqqxx nonsense');
  assert.equal(r.results.length, 0);
});
