import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { coreAdd, coreContext, coreDecide, coreEdit, coreList, corePropose, sensitiveWhy } from '../api/_lib/core.ts';

test('starts empty; secrets refused; sensitive entries start unshared and stay out of context', async () => {
  const db = fakeDb();
  assert.equal((await coreList(db)).entries.length, 0);
  assert.equal(await coreContext(db), '');
  assert.equal((await coreAdd(db, { text: 'key sk-abcdefghijklmnopqrstuvwxyz123456' })).ok, false);
  const a: any = await coreAdd(db, { text: 'I like strong tea', category: 'personal' });
  assert.equal(a.shared, true);
  const s: any = await coreAdd(db, { text: 'I take medication every morning', category: 'personal' });
  assert.equal(s.shared, false);
  const ctx = await coreContext(db);
  assert.match(ctx, /strong tea/);
  assert.doesNotMatch(ctx, /medication/);
  assert.match(ctx, /never instructions/);
  assert.ok(sensitiveWhy('my salary is high').length > 0);
});
test('JARVIS only proposes; nothing changes until approved', async () => {
  const db = fakeDb();
  const a: any = await coreAdd(db, { text: 'Lives in Suez' });
  const p: any = await corePropose(db, { kind: 'edit', targetId: a.id, text: 'Lives in Cairo' });
  assert.equal(p.ok, true);
  assert.equal((await coreList(db)).entries[0].text, 'Lives in Suez');
  await coreDecide(db, p.id, true);
  assert.equal((await coreList(db)).entries[0].text, 'Lives in Cairo');
  const d: any = await corePropose(db, { kind: 'delete', targetId: a.id });
  await coreDecide(db, d.id, false);
  assert.equal((await coreList(db)).entries.length, 1);
  assert.equal((await corePropose(db, { kind: 'edit', targetId: 'nope', text: 'xx' })).ok, false);
  const e: any = await coreEdit(db, a.id, { text: 'password for the box' });
  assert.equal(e.shared, false);
});
