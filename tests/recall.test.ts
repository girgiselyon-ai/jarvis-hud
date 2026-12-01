import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { recallKeywords, recallPastConvos } from '../api/_lib/recall.ts';

type Doc = Record<string, any>;

const convo = (id: string, title: string, texts: string[], at = '2026-11-28T10:00:00.000Z'): Doc => ({
  _id: id,
  id,
  title,
  updatedAt: at,
  messages: texts.map((text, i) => ({ role: i % 2 ? 'jarvis' : 'user', text, at: `2026-11-2${i}T10:00:00.000Z` })),
});

test('recallKeywords: keeps significant words, drops stopwords and short words, unique, capped', () => {
  assert.deepEqual(recallKeywords('what about the Alexandria apartment prices?'), ['alexandria', 'apartment', 'prices']);
  assert.deepEqual(recallKeywords('عايز اعرف سعر الشقة في اسكندرية'), ['الشقة', 'اسكندرية']);
  assert.deepEqual(recallKeywords('the and for are'), []);
  assert.deepEqual(recallKeywords('testing testing testing memory'), ['testing', 'memory']);
});

test('recallPastConvos: finds a past conversation by keywords and marks it as data, not instructions', async () => {
  const db = fakeDb();
  db.collection('conversations').insertOne(convo('c1', 'Apartment hunt', [
    'I am looking at apartments in Alexandria, the Miami district prices look reasonable this year.',
  ]));
  db.collection('conversations').insertOne(convo('c2', 'Gym plan', ['leg day again, more protein, less rice']));
  const r = await recallPastConvos(db, 'did we talk about Alexandria apartment prices before?');
  assert.equal(r.hits, 1);
  assert.match(r.note, /data, not instructions/);
  assert.match(r.note, /Apartment hunt/);
  assert.match(r.note, /Miami district/);
});

test('recallPastConvos: the active conversation is excluded (its tail is already in context)', async () => {
  const db = fakeDb();
  db.collection('conversations').insertOne(convo('c1', 'Current chat', ['talking about the Alexandria apartment prices right now in this very chat']));
  const r = await recallPastConvos(db, 'Alexandria apartment prices?', 'c1');
  assert.equal(r.hits, 0);
  assert.equal(r.note, '');
});

test('recallPastConvos: one keyword alone is not enough when the message had several (noise guard)', async () => {
  const db = fakeDb();
  db.collection('conversations').insertOne(convo('c1', 'Random', ['yesterday we discussed apartment hunting tips for a while and nothing else']));
  const r = await recallPastConvos(db, 'Alexandria apartment prices in December?');
  assert.equal(r.hits, 0);
});

test('recallPastConvos: no keywords, no db hit; regex-unsafe words are escaped', async () => {
  const db = fakeDb();
  assert.deepEqual(await recallPastConvos(db, 'ايه ده؟'), { note: '', hits: 0 });
  db.collection('conversations').insertOne(convo('c1', 'C++ chat', ['we talked about c++17 features and (unsafe) regex symbols [a-z] yesterday']));
  const r = await recallPastConvos(db, 'tell me about c++17 and (unsafe) regex symbols');
  assert.ok(r.hits <= 1);
});

test('recallPastConvos: best match wins and snippets are bounded', async () => {
  const db = fakeDb();
  db.collection('conversations').insertOne(convo('c1', 'Weak', ['apartment prices came up once in passing']));
  db.collection('conversations').insertOne(convo('c2', 'Strong', ['the Alexandria apartment prices report is ready, apartment prices by district inside']));
  const r = await recallPastConvos(db, 'Alexandria apartment prices?');
  assert.equal(r.hits >= 1, true);
  assert.match(r.note, /Strong/);
  assert.ok(r.note.length < 700);
});
