// His item: cancel or edit a reminder or an open promise from chat. Found by text or id, changed in place
// (R1, no card), cancelled as a state change rather than a delete, and never guessed when several match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { addReminder, findReminder, editReminder, cancelReminder } from '../api/_lib/reminders.ts';
import { promiseAdd, findPromise, promiseEdit, promiseCancel, promiseList } from '../api/_lib/promises.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);

const future = (mins = 60) => new Date(Date.now() + mins * 60_000).toISOString();

test('a reminder is found by its text, edited in place, then cancelled without being deleted', async () => {
  const db = fakeDb();
  await addReminder(db, 'call mom', future(), 'user');
  await addReminder(db, 'pay the bill', future(), 'user');
  const found = await findReminder(db, 'mom');
  assert.equal(found.row?.text, 'call mom');
  const edited = await editReminder(db, String(found.row?._id), { text: 'call mom at 8', at: future(120) });
  assert.equal(edited.ok, true);
  assert.equal(edited.text, 'call mom at 8');
  assert.equal((await cancelReminder(db, String(found.row?._id))).ok, true);
  const row = await db.collection('reminders').findOne({ _id: String(found.row?._id) });
  assert.equal(row?.status, 'cancelled', 'cancelled is a state, the row is still there');
  assert.equal((await cancelReminder(db, String(found.row?._id))).ok, false, 'a second cancel says it is already done');
});

test('an ambiguous snippet is reported, never guessed, and an empty edit is refused', async () => {
  const db = fakeDb();
  await addReminder(db, 'call mom', future(), 'user');
  await addReminder(db, 'call dad', future(), 'user');
  const found = await findReminder(db, 'call');
  assert.equal(found.row, null);
  assert.equal(found.many.length, 2);
  assert.equal((await editReminder(db, String(found.many[0]._id), {})).ok, false);
  assert.equal((await editReminder(db, String(found.many[0]._id), { at: '2020-01-01T00:00:00Z' })).ok, false, 'a past time is refused');
});

test('an open promise is edited, then cancelled and leaves the open list', async () => {
  const db = fakeDb();
  await promiseAdd(db, { text: 'send the report', who: 'user' });
  const found = await findPromise(db, 'report');
  assert.equal(found.row?.text, 'send the report');
  const edited = await promiseEdit(db, String(found.row?._id), { text: 'send the final report', dueAt: '2027-01-01T10:00:00+02:00' });
  assert.equal(edited.ok, true);
  assert.equal(edited.text, 'send the final report');
  assert.equal((await promiseCancel(db, String(found.row?._id))).ok, true);
  assert.equal((await promiseList(db)).open.length, 0, 'a cancelled promise is closed, not open');
  assert.equal((await promiseCancel(db, String(found.row?._id))).ok, false);
});
