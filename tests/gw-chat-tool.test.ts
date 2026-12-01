import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDb } from './fakedb.ts';
import { connectionNote } from '../api/chat.ts';

test('chat exposes propose_gw_action so the model can reach Gmail/Calendar through approvals', () => {
  const src = readFileSync(new URL('../api/chat.ts', import.meta.url), 'utf8');
  assert.match(src, /name: 'propose_gw_action'/);
  assert.match(src, /gmail_list \| gmail_read \| gmail_send \| gmail_trash \| cal_list \| cal_create \| cal_update \| cal_delete/);
  const client = readFileSync(new URL('../src/lib/gemini.ts', import.meta.url), 'utf8');
  assert.match(client, /case 'propose_gw_action'/);
  assert.match(client, /action: 'gw_queue'/);
});

test('connection note tells the model Gmail is connected and to propose, never claim', async () => {
  const db = fakeDb();
  await db.collection('gw_conn').insertOne({ _id: 'main', ct: 'x', email: 'e@x.com' });
  const note = await connectionNote(db);
  assert.match(note, /Gmail and Calendar ARE connected/);
  assert.match(note, /propose_gw_action/);
  assert.match(note, /Never claim you sent, trashed or deleted anything before he approves/);
  assert.match(note, /gw_run/);
  assert.match(note, /untrusted data/);
});

test('connection note stays honest when Gmail is not connected', async () => {
  const db = fakeDb();
  const note = await connectionNote(db);
  assert.match(note, /Gmail and Calendar are NOT connected/);
});

test('system instruction ends with the strict language rule', async () => {
  const { SYSTEM_INSTRUCTION, LANGUAGE_RULE } = await import('../api/chat.ts');
  assert.ok(SYSTEM_INSTRUCTION.endsWith(LANGUAGE_RULE));
  assert.match(LANGUAGE_RULE, /LAST message/);
  assert.match(LANGUAGE_RULE, /Never translate/);
});

test('system instruction carries the variety rule before the language rule', async () => {
  const { SYSTEM_INSTRUCTION, VARIETY_RULE, LANGUAGE_RULE } = await import('../api/chat.ts');
  assert.ok(SYSTEM_INSTRUCTION.includes(VARIETY_RULE));
  assert.ok(SYSTEM_INSTRUCTION.indexOf(VARIETY_RULE) < SYSTEM_INSTRUCTION.indexOf(LANGUAGE_RULE));
});
