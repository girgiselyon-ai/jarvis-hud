import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeDb } from './fakedb.ts';
import { composeReply, draftReply } from '../api/_lib/gworkspace.ts';

const ctx = { to: 'nadia@delta.example', subject: 'Re: the quote', threadId: 'th-1', inReplyTo: '<m1@x>', references: '<m0@x> <m1@x>' };

test('a reply suggestion needs the message it answers and your own words', () => {
  assert.equal(composeReply({ text: 'thanks' }, ctx).ok, false, 'no message id');
  assert.equal(composeReply({ messageId: 'abc', text: '  ' }, ctx).ok, false, 'no words');
  const long = composeReply({ messageId: 'abc123', text: 'x'.repeat(20_001) }, ctx);
  assert.equal(long.ok, false);
  const missing = composeReply({ messageId: 'abc123', text: 'hi' }, { to: '', subject: '' });
  assert.equal(missing.ok, false, 'no usable address is refused, never guessed');
});

test('the body is exactly your words and the basis says so', () => {
  const r = composeReply({ messageId: 'abc123', text: '  I will send the deck on Monday.  ' }, ctx);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.suggestion.body, 'I will send the deck on Monday.');
  assert.equal(r.suggestion.to, 'nadia@delta.example');
  assert.equal(r.suggestion.subject, 'Re: the quote');
  assert.equal(r.suggestion.threadId, 'th-1');
  assert.match(String(r.suggestion.basis), /your words/);
  assert.match(String(r.suggestion.basis), /No sentence was written by JARVIS/);
});

test('without a connection the suggestion is refused honestly and nothing is queued', async () => {
  const db = fakeDb();
  const r: any = await draftReply(db, { messageId: 'abc123', text: 'I will send the deck' });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /not connected/i);
  const queued = await db.collection('gw_actions').find({}).toArray();
  assert.equal(queued.length, 0, 'no send was queued without a connection');
});

test('the draft path never sends: it only queues a gmail_send that waits for approval', () => {
  const src = fs.readFileSync(new URL('../api/_lib/gworkspace.ts', import.meta.url), 'utf8');
  const start = src.indexOf('export async function draftReply');
  assert.ok(start > 0);
  const body = src.slice(start, src.indexOf('export async function queueGwAction', start));
  assert.ok(body.includes("queueGwAction(db, 'gmail_send'"), 'the only effect is a queued send');
  assert.ok(!/messages\/send/.test(body), 'drafting never calls the Gmail send endpoint');
  assert.ok(/Nothing was sent/.test(body), 'the answer says plainly that nothing was sent');
});
