import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { MAX_CONTACTS, contactAdd, contactList, dealAdd, dealList, dealStage, pipelineOf } from '../api/_lib/crm.ts';

const audits = async (db: any) => (await db.collection('net_audit').find({}).toArray()).map((x: any) => x.type);

test('a contact needs a name and is recorded with what you typed, nothing more', async () => {
  const db = fakeDb();
  assert.equal((await contactAdd(db, { name: '   ' })).ok, false);
  const c: any = await contactAdd(db, { name: 'Nadia', org: 'Delta Co', email: 'n@delta.example', notes: 'met at the expo' });
  assert.equal(c.ok, true);
  const list: any = await contactList(db);
  assert.equal(list.contacts.length, 1);
  assert.equal(list.contacts[0].name, 'Nadia');
  assert.equal(list.contacts[0].org, 'Delta Co');
  assert.equal(list.contacts[0].phone, '');
  assert.ok((await audits(db)).includes('crm_contact_added'));
});

test('a deal with no amount is recorded with no amount, never as zero', async () => {
  const db = fakeDb();
  const d: any = await dealAdd(db, { title: 'Annual licence', nextStep: 'send the quote' });
  assert.equal(d.ok, true);
  assert.equal(d.deal.amount, null);
  assert.equal(d.deal.currency, null);
  const list: any = await dealList(db);
  assert.equal(list.deals[0].amount, null);
  assert.equal(list.pipeline.withoutAmount, 1);
  assert.equal(list.pipeline.byCurrency.length, 0, 'nothing is counted, so there is no total');
  assert.equal(list.pipeline.open, 1);
});

test('an amount needs its currency, and a non-number is refused', async () => {
  const db = fakeDb();
  assert.equal((await dealAdd(db, { title: 'Deal', amount: 5000 })).ok, false, 'no currency');
  assert.equal((await dealAdd(db, { title: 'Deal', amount: 'lots', currency: 'EGP' })).ok, false);
  assert.equal((await dealAdd(db, { title: 'Deal', amount: 5000, currency: 'egp' })).ok, true);
});

test('the pipeline total counts per currency, leaves lost deals out, and says what it left out', async () => {
  const db = fakeDb();
  await dealAdd(db, { title: 'a', amount: 1000, currency: 'EGP', stage: 'won' });
  await dealAdd(db, { title: 'b', amount: 2000, currency: 'EGP', stage: 'proposal' });
  await dealAdd(db, { title: 'c', amount: 9000, currency: 'EGP', stage: 'lost' });
  await dealAdd(db, { title: 'd', amount: 300, currency: 'USD', stage: 'qualified' });
  await dealAdd(db, { title: 'e', stage: 'lead' });
  const list: any = await dealList(db);
  const egp = list.pipeline.byCurrency.find((p: any) => p.currency === 'EGP');
  assert.equal(egp.total, 3000, 'the lost deal is not in the total');
  assert.equal(egp.counted, 2);
  assert.equal(list.pipeline.byCurrency.find((p: any) => p.currency === 'USD').total, 300);
  assert.equal(list.pipeline.withoutAmount, 1);
  assert.equal(list.pipeline.won, 1);
  assert.equal(list.pipeline.lost, 1);
  assert.equal(list.pipeline.open, 3);
});

test('a deal moves between stages, and a wrong stage or a missing deal is refused', async () => {
  const db = fakeDb();
  const d: any = await dealAdd(db, { title: 'Move me' });
  assert.equal((await dealStage(db, d.id, 'signed')).ok, false);
  assert.equal((await dealStage(db, 'crm-d-nope', 'won')).ok, false);
  assert.equal((await dealStage(db, d.id, 'won')).ok, true);
  const list: any = await dealList(db);
  assert.equal(list.deals[0].stage, 'won');
  assert.ok((await audits(db)).includes('crm_deal_stage'));
});

test('a deal can be put under a contact and shows there; an unknown contact is refused', async () => {
  const db = fakeDb();
  const c: any = await contactAdd(db, { name: 'Hassan' });
  assert.equal((await dealAdd(db, { title: 'x', contactId: 'crm-c-nope' })).ok, false);
  assert.equal((await dealAdd(db, { title: 'Retainer', contactId: c.id, amount: 1200, currency: 'EGP' })).ok, true);
  const list: any = await contactList(db);
  assert.equal(list.contacts[0].deals.length, 1);
  assert.equal(list.contacts[0].deals[0].title, 'Retainer');
  const deals: any = await dealList(db);
  assert.equal(deals.deals[0].contact, 'Hassan');
});

test('pipelineOf handles an empty list without inventing a total', () => {
  const p = pipelineOf([]);
  assert.deepEqual(p.byCurrency, []);
  assert.equal(p.withoutAmount, 0);
  assert.equal(p.open, 0);
});

test('the contact list is capped instead of silently dropping old rows', async () => {
  const db = fakeDb();
  for (let i = 0; i < MAX_CONTACTS; i++) await db.collection('crm_contacts').insertOne({ _id: `crm-c-${i}`, name: `c${i}` });
  const over: any = await contactAdd(db, { name: 'one more' });
  assert.equal(over.ok, false);
  assert.equal((await db.collection('crm_contacts').countDocuments({})), MAX_CONTACTS);
});
