import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { addReminder, listReminders, dismissReminder, fireDueReminders } from '../api/_lib/reminders.ts';

const future = () => new Date(Date.now() + 3600_000).toISOString();

test('addReminder validates text and time', async () => {
  const db = fakeDb();
  assert.equal((await addReminder(db, '', future(), 'user')).ok, false, 'empty text refused');
  assert.equal((await addReminder(db, 'call mom', 'not-a-date', 'user')).ok, false, 'bad date refused');
  assert.equal((await addReminder(db, 'call mom', '2020-01-01T00:00:00Z', 'user')).ok, false, 'past refused');
  const ok = await addReminder(db, 'call mom', future(), 'user');
  assert.equal(ok.ok, true, 'valid reminder accepted');
});

test('listReminders splits due and upcoming; dismiss removes', async () => {
  const db = fakeDb();
  await addReminder(db, 'soon one', new Date(Date.now() + 60_000).toISOString(), 'user');
  await addReminder(db, 'later one', new Date(Date.now() + 7200_000).toISOString(), 'user');
  let l = await listReminders(db);
  assert.equal(l.upcoming.length, 2);
  assert.equal(l.due.length, 0, 'nothing due yet');
  const fired = await fireDueReminders(db, new Date(Date.now() + 120_000));
  assert.equal(fired.fired, 1, 'only the soon one fires');
  l = await listReminders(db);
  assert.equal(l.due.length, 1);
  assert.equal(l.upcoming.length, 1);
  const id = l.due[0].id;
  assert.equal((await dismissReminder(db, id)).ok, true);
  assert.equal((await dismissReminder(db, id)).ok, false, 'double dismiss refused');
  l = await listReminders(db);
  assert.equal(l.due.length, 0, 'dismissed reminder leaves the list');
});

test('fireDueReminders audits reminder_due once per reminder', async () => {
  const db = fakeDb();
  await addReminder(db, 'x', new Date(Date.now() + 1000).toISOString(), 'model');
  await fireDueReminders(db, new Date(Date.now() + 2000));
  const again = await fireDueReminders(db, new Date(Date.now() + 3000));
  assert.equal(again.fired, 0, 'a fired reminder never fires twice');
});
