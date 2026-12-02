// Stage 12: open promises. Add/propose/decide/close lifecycle, due resurfacing fires once,
// overdue sorting, and validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { promiseAdd, promisePropose, promiseDecide, promiseClose, promiseList, fireDuePromises } from '../api/_lib/promises.ts';

process.env.JARVIS_MASTER_KEY = 'x'.repeat(48);

test('the user adds directly; JARVIS only proposes; approval tracks it, rejection closes it', async () => {
  const db = fakeDb();
  const a = await promiseAdd(db, { text: 'send the monthly report', who: 'user' });
  assert.equal(a.ok, true);
  let list = await promiseList(db);
  assert.equal(list.open.length, 1);
  assert.equal(list.open[0].source, 'user');

  const p = await promisePropose(db, { text: 'follow up on the quote', who: 'jarvis', dueAt: '2027-01-01T10:00:00+02:00' }, 'said in chat');
  assert.equal(p.ok, true);
  list = await promiseList(db);
  assert.equal(list.proposed.length, 1);
  assert.equal(list.open.length, 1); // not tracked before approval

  const bad = await promiseDecide(db, 'prm-nope', true);
  assert.equal(bad.ok, false);

  const d = await promiseDecide(db, p.id, true, 'follow up on the quote with the vendor');
  assert.equal(d.ok, true);
  list = await promiseList(db);
  assert.equal(list.open.length, 2);
  assert.ok(list.open.some((x: any) => x.text === 'follow up on the quote with the vendor'));

  const p2 = await promisePropose(db, { text: 'maybe revisit pricing', who: 'jarvis' });
  await promiseDecide(db, p2.id, false);
  list = await promiseList(db);
  assert.equal(list.proposed.length, 0);
  assert.ok(list.closed.some((x: any) => x.outcome === 'rejected'));
});

test('close marks kept or dropped once; due promises fire one notice only', async () => {
  const db = fakeDb();
  const past = new Date(Date.now() - 60000).toISOString();
  const a = await promiseAdd(db, { text: 'call the bank', who: 'user', dueAt: past });
  assert.equal(a.ok, true);
  const b = await promiseAdd(db, { text: 'no due date task', who: 'jarvis' });
  assert.equal(b.ok, true);

  const list = await promiseList(db);
  assert.equal(list.open[0].text, 'call the bank'); // overdue first

  const f1 = await fireDuePromises(db);
  assert.equal(f1.fired, 1); // only the due one
  const f2 = await fireDuePromises(db);
  assert.equal(f2.fired, 0); // never twice
  const audits = await db.collection('net_audit').find({}).toArray();
  assert.equal(audits.filter((x: any) => x.type === 'promise_due').length, 1);

  const c = await promiseClose(db, a.id, 'kept');
  assert.equal(c.ok, true);
  const again = await promiseClose(db, a.id, 'kept');
  assert.equal(again.ok, false); // already closed
  const list2 = await promiseList(db);
  assert.equal(list2.open.length, 1);
  assert.ok(list2.closed.some((x: any) => x.outcome === 'kept'));
});

test('validation: secrets refused, bad dates refused, junk who defaults to jarvis', async () => {
  const db = fakeDb();
  assert.equal((await promiseAdd(db, { text: 'x' })).ok, false);
  assert.equal((await promiseAdd(db, { text: 'pay card 4111 1111 1111 1111 today' })).ok, false);
  assert.equal((await promiseAdd(db, { text: 'valid promise', dueAt: 'not a date' })).ok, false);
  const ok = await promiseAdd(db, { text: 'valid promise', who: 'someone' });
  assert.equal(ok.ok, true);
  const list = await promiseList(db);
  assert.equal(list.open[0].who, 'jarvis');
});
