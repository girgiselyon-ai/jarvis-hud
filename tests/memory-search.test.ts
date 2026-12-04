import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { FLOOR, normalize, scoreOf, semanticSearch, snippet, stem, tokens, wordScore } from '../api/_lib/memory-search.ts';

test('words meet their base form and the Arabic article is dropped', () => {
  assert.equal(normalize('القهوة'), 'قهوه');
  assert.equal(stem('coffees'), 'coffe');
  assert.equal(stem('meetings'), 'meeting');
  assert.ok(tokens('Where did I put the car keys?').includes('car'));
  assert.ok(!tokens('the and of').length, 'stopwords alone leave nothing to search');
});

test('a typo and a listed synonym still meet the word, an unrelated word does not', () => {
  assert.equal(wordScore('coffee', 'coffee'), 1);
  assert.equal(wordScore('coffe', 'coffee'), 0.7, 'the same word after stemming is still a strong match');
  assert.equal(wordScore('car', normalize('عربية')), 0.8, 'listed synonym');
  assert.ok(wordScore('invioce', 'invoice') >= FLOOR, 'a swapped letter still meets the word');
  assert.equal(wordScore('helicopter', 'invoice'), 0);
});

test('a memory comes back by meaning, with its source and the line that matched', async () => {
  const db = fakeDb();
  await db.collection('core_memory').insertOne({ _id: 'm1', text: 'He parks the عربية in the garage under the building.' });
  await db.collection('core_memory').insertOne({ _id: 'm2', text: 'His favourite drink is coffee with no sugar.' });
  const r: any = await semanticSearch(db, { query: 'where is my car' });
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].id, 'm1');
  assert.equal(r.results[0].source, 'memory');
  assert.ok(r.results[0].score >= FLOOR);
  assert.match(String(r.results[0].snippet), /garage/);
  assert.match(String(r.note), /score is shown/);
});

test('past conversations are searched too', async () => {
  const db = fakeDb();
  await db.collection('conversations').insertOne({ _id: 'c1', messages: [{ text: 'we agreed the invoice goes out on Monday' }, { text: 'lunch tomorrow' }] });
  const r: any = await semanticSearch(db, { query: 'when does the invioce go out' });
  assert.equal(r.results.length, 1);
  assert.equal(r.results[0].source, 'conversation');
  assert.equal(r.results[0].id, 'c1');
});

test('nothing close means an honest empty answer, never the nearest guess', async () => {
  const db = fakeDb();
  await db.collection('core_memory').insertOne({ _id: 'm1', text: 'He likes coffee.' });
  const r: any = await semanticSearch(db, { query: 'helicopter licence renewal' });
  assert.equal(r.ok, true);
  assert.equal(r.found, 0);
  assert.equal(r.results.length, 0);
  assert.match(String(r.note), /honest empty result/);
});

test('an empty query or one with only filler words is refused', async () => {
  const db = fakeDb();
  assert.equal((await semanticSearch(db, { query: '   ' })).ok, false);
  assert.equal((await semanticSearch(db, { query: 'the and of' })).ok, false);
});

test('the snippet shows the words around the match, and a short text is returned whole', () => {
  const long = 'x'.repeat(400) + ' invoice for the client ' + 'y'.repeat(400);
  const s = snippet(long, ['invoice'], 120);
  assert.ok(s.includes('invoice'));
  assert.ok(s.length <= 130);
  assert.equal(snippet('short text', ['short'], 120), 'short text');
});

test('scoreOf averages the query words, so one strong word cannot carry a long unrelated query', () => {
  const doc = tokens('coffee in the morning');
  assert.ok(scoreOf(['coffee'], doc) === 1);
  assert.ok(scoreOf(['coffee', 'helicopter', 'licence'], doc) < 0.4);
});
