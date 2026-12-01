import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { linksOf, slugOf, wikiApproveDraft, wikiDecide, wikiList, wikiPropose, wikiSearch } from '../api/_lib/wiki.ts';

test('links are parsed to slugs', () => {
  assert.deepEqual(linksOf('See [[Stoic Ethics]] and [[stoic ethics]] and [[Zeno]]'), ['stoic-ethics', 'zeno']);
  assert.equal(slugOf('Hello, World!'), 'hello-world');
});
test('new page from JARVIS is a draft the brain cannot read until Elyon approves', async () => {
  const db = fakeDb();
  const r: any = await wikiPropose(db, { title: 'Stoic Ethics', body: 'Virtue is the only good. See [[Zeno]].' });
  assert.equal(r.kind, 'draft');
  const s: any = await wikiSearch(db, 'virtue');
  assert.equal(s.pages.length, 0);
  assert.equal(((await wikiApproveDraft(db, r.slug)) as any).ok, true);
  assert.equal(((await wikiSearch(db, 'virtue')) as any).pages.length, 1);
  const l: any = await wikiList(db);
  assert.deepEqual(l.pages[0].broken, ['zeno']);
});
test('edit of an existing page is only a proposal; secrets refused; stale proposal fails', async () => {
  const db = fakeDb();
  const a: any = await wikiPropose(db, { title: 'Topic', body: 'original text here' });
  await wikiApproveDraft(db, a.slug);
  const p: any = await wikiPropose(db, { title: 'Topic', body: 'changed text here' });
  assert.equal(p.kind, 'edit');
  assert.equal(((await wikiList(db)) as any).pages[0].body, 'original text here');
  await db.collection('wiki_pages').updateOne({ _id: a.slug }, { $set: { updatedAt: 'later' } });
  assert.equal(((await wikiDecide(db, p.id, true)) as any).ok, false);
  assert.equal(((await wikiPropose(db, { title: 'Key', body: 'token sk-abcdefghijklmnopqrstuvwxyz123456' })) as any).ok, false);
});
test('a JARVIS wiki draft shows in the inbox as an approval item (bell + cosmos dot)', async () => {
  const { inbox } = await import('../api/_lib/inbox.ts');
  const db = fakeDb();
  const r: any = await wikiPropose(db, { title: 'Stoic Ethics', body: 'Virtue is the only good.' });
  assert.equal(r.kind, 'draft');
  const box: any = await inbox(db);
  const item = box.items.find((i: any) => i.type === 'wiki');
  assert.ok(item, 'draft wiki page must appear in the inbox');
  assert.equal(item.id, r.slug);
  assert.deepEqual(item.body, { action: 'wiki_approve_draft', slug: r.slug });
});
test('chat context learns about a fresh approval (decisionsNote)', async () => {
  const { decisionsNote } = await import('../api/chat.ts');
  const db = fakeDb();
  const r: any = await wikiPropose(db, { title: 'Stoic Ethics', body: 'Virtue is the only good.' });
  await wikiApproveDraft(db, r.slug);
  const note = await decisionsNote(db);
  assert.ok(note.includes('wiki draft approved'), note);
  assert.ok(note.includes('stoic-ethics'), note);
});
