import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HONESTY } from '../api/_lib/identity';
import { SYSTEM_INSTRUCTION, connectionNote } from '../api/chat';
import { fakeDb } from './fakedb';

test('the honesty rule forbids claiming unconfirmed saves, sends and deletes', () => {
  assert.match(HONESTY, /Never claim that anything was saved/);
  assert.match(HONESTY, /unless a tool result in this conversation explicitly confirmed/);
  assert.match(HONESTY, /say plainly that nothing was saved or sent/);
  assert.match(HONESTY, /Never invent a file name, a link, a confirmation or a success message/);
});

test('the chat system instruction carries the honesty rule', () => {
  assert.ok(SYSTEM_INSTRUCTION.includes(HONESTY));
});

test('the client local-brain fallback carries the same rule', () => {
  const jarvisClient = readFileSync(new URL('../src/lib/jarvis.ts', import.meta.url), 'utf8');
  assert.match(jarvisClient, /import \{ HONESTY \} from '\.\.\/\.\.\/api\/_lib\/identity'/);
  assert.match(jarvisClient, /\$\{HONESTY\}/);
});

test('with nothing connected, the model is told Drive and Gmail/Calendar are off', async () => {
  const note = await connectionNote(fakeDb());
  assert.match(note, /Google Drive is NOT connected/);
  assert.match(note, /nothing was saved|it was not saved/);
  assert.match(note, /Gmail and Calendar are NOT connected/);
});

test('a connected service drops its warning line', async () => {
  const db = fakeDb();
  await db.collection('drive_conn').insertOne({ _id: 'main', ct: 'x', iv: 'y', tag: 'z' });
  await db.collection('gw_conn').insertOne({ _id: 'main', ct: 'x', iv: 'y', tag: 'z' });
  const note = await connectionNote(db);
  assert.doesNotMatch(note, /NOT connected/);
  // connected Gmail tells the model to propose via approvals, never to claim
  assert.match(note, /Gmail and Calendar ARE connected/);
  assert.match(note, /propose_gw_action/);
});
