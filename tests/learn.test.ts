import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { coreAdd, coreDecide, coreList } from '../api/_lib/core.ts';
import { learnFromTurn, learnable, parseCandidates, setLearning, DAILY_CAP } from '../api/_lib/learn.ts';

const ask = (reply: string) => async () => reply;
const MSG = 'I always prefer short answers and I work in construction in Suez';

test('learning only proposes; nothing is saved until approved; source is kept', async () => {
  const db = fakeDb();
  const r: any = await learnFromTurn(db, MSG, ask('[{"text":"Prefers short answers","category":"preference","importance":4}]'));
  assert.equal(r.proposed, 1);
  const l: any = await coreList(db);
  assert.equal(l.entries.length, 0);
  assert.equal(l.proposals.length, 1);
  assert.equal(l.proposals[0].source, 'learned');
  assert.match(l.proposals[0].evidence, /short answers/);
  await coreDecide(db, l.proposals[0].id, true, 'Prefers very short answers');
  const l2: any = await coreList(db);
  assert.equal(l2.entries[0].text, 'Prefers very short answers');
  assert.equal(l2.entries[0].source, 'learned');
  assert.equal(l2.entries[0].category, 'preference');
});
test('rejected proposals save nothing; duplicates and sensitive items are never proposed', async () => {
  const db = fakeDb();
  await coreAdd(db, { text: 'Prefers short answers' });
  const a: any = await learnFromTurn(db, MSG, ask('[{"text":"Prefers short answers","category":"preference"},{"text":"Takes medication daily","category":"personal"},{"text":"Works in construction","category":"personal"}]'));
  assert.equal(a.proposed, 1);
  const l: any = await coreList(db);
  assert.equal(l.proposals[0].text, 'Works in construction');
  await coreDecide(db, l.proposals[0].id, false);
  assert.equal(((await coreList(db)) as any).entries.length, 1);
});
test('pause, daily cap, junk input, bad model output', async () => {
  const db = fakeDb();
  await setLearning(db, false);
  assert.equal(((await learnFromTurn(db, MSG, ask('[{"text":"Likes tea a lot"}]'))) as any).skipped, 'paused');
  await setLearning(db, true);
  assert.equal(((await learnFromTurn(db, 'tell me the weather in Cairo tomorrow', ask('not json'))) as any).proposed, 0);
  assert.equal(learnable('[AUTO-CONTINUE: he approved reading x <<<PAGE TEXT'), false);
  assert.equal(learnable('check https://example.com for a phone number please'), false);
  assert.equal(learnable('ok'), false);
  assert.equal(learnable('بحب القهوة'), true);
  assert.deepEqual(parseCandidates('[{"text":"x"}]'), []);
  const db2 = fakeDb();
  for (let i = 0; i < DAILY_CAP; i++) await learnFromTurn(db2, 'tell me the weather in Cairo ' + i, ask('[]'));
  assert.equal(((await learnFromTurn(db2, MSG, ask('[{"text":"Likes tea a lot"}]'))) as any).skipped, 'daily cap');
  const db3 = fakeDb();
  for (let i = 0; i < 10; i++) await learnFromTurn(db3, MSG + i, ask(`[{"text":"Unique fact number ${i} about him"}]`));
  assert.equal(((await learnFromTurn(db3, MSG, ask('[{"text":"Another fact entirely"}]'))) as any).skipped, 'proposals waiting');
});

test('plain preference sentences in Arabic and English still produce a proposal when the model returns nothing', async () => {
  for (const msg of ['بحب مثلا الردود المختصرة', 'I like short answers', 'أنا دايما بشتغل بالليل']) {
    const db = fakeDb();
    const r: any = await learnFromTurn(db, msg, ask('[]'));
    assert.equal(r.proposed, 1, msg);
  }
  for (const msg of ['what do you like about this plan?', 'هل بتحب القهوة؟', 'please summarise this', 'ok thanks']) {
    const db = fakeDb();
    assert.equal(((await learnFromTurn(db, msg, ask('[]'))) as any).proposed ?? 0, 0, msg);
  }
  const db = fakeDb();
  assert.equal(((await learnFromTurn(db, 'I like my password is hunter2', ask('[]'))) as any).proposed, 0);
});

test('inside a project chat, project-scoped facts are routed to the project and core ones stay in Core', async () => {
  const db = fakeDb();
  const ask = async () => JSON.stringify([
    { text: 'The site must be plain PHP only', category: 'general', importance: 4, scope: 'project' },
    { text: 'Prefers short answers in Arabic', category: 'preference', importance: 3, scope: 'core' },
  ]);
  const out: any = await learnFromTurn(db, 'I want short answers in Arabic, and the site must be plain PHP only', ask, { id: 'p-1', name: 'DCMS Pro' });
  assert.equal(out.proposed, 1);
  assert.equal(out.projectProposals.length, 1);
  assert.match(out.projectProposals[0].text, /PHP/);
  assert.equal(out.project.id, 'p-1');
  assert.equal((await db.collection('core_proposals').find({ status: 'pending' }).toArray()).length, 1);
});
test('without a project everything stays in Core exactly as before', async () => {
  const db = fakeDb();
  const ask = async () => JSON.stringify([{ text: 'The site must be plain PHP only', category: 'general', importance: 4, scope: 'project' }]);
  const out: any = await learnFromTurn(db, 'I want the site to be plain PHP only please', ask);
  assert.equal(out.proposed, 1);
  assert.equal(out.projectProposals, undefined);
});

test('the coffee case end to end: a learned fact that opposes a saved one shows the tension on its card', async () => {
  const db = fakeDb();
  await coreAdd(db, { text: 'Hates coffee', category: 'preference' });
  const r: any = await learnFromTurn(db, 'remeber i love coffe', ask('[{"text":"Loves coffee","category":"preference","importance":3}]'));
  assert.equal(r.proposed, 1);
  const l: any = await coreList(db);
  const p = l.proposals[0];
  assert.equal(p.text, 'Loves coffee');
  assert.equal(p.conflicts.length, 1);
  assert.match(String(p.conflicts[0].why), /opposite feelings/);
  assert.match(String(p.conflicts[0].text), /Hates coffee/);
  // It is a report, not a refusal: nothing was overwritten and the first entry is untouched.
  assert.equal(l.entries.length, 1);
  assert.equal(l.entries[0].text, 'Hates coffee');
});
