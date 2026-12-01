import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { recallPastConvos } from '../api/_lib/recall.ts';
import { appendMessage, chatProject, createProject, isGeneralChat, listConversations, newConversation, projectContext, rememberFact, searchMemory, switchConversation, switchProject, activeConversation } from '../src/lib/projects.ts';

const store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
(globalThis as any).window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
(globalThis as any).fetch = async () => ({ ok: false, json: async () => ({}) });

test('chats belong to projects; memory and search stay inside the project; general chats have none', () => {
  const a = createProject('Alpha');
  const b = createProject('Beta');
  switchProject(a.id);
  const ca = newConversation();
  assert.equal(ca.projectId, a.id);
  rememberFact('alpha secret plan');
  assert.equal(chatProject()?.id, a.id);
  switchProject(b.id, true);
  assert.equal(activeConversation(), null);
  appendMessage('user', 'hello from beta');
  const cb = activeConversation()!;
  assert.equal(cb.projectId, b.id);
  rememberFact('beta budget');
  assert.deepEqual(searchMemory('alpha').map((x) => x.text), []);
  assert.equal(projectContext('budget')?.name, 'Beta');
  // reopening Alpha's chat pins the project again
  switchConversation(ca.id);
  assert.equal(chatProject()?.id, a.id);
  assert.deepEqual(searchMemory('beta').map((x) => x.text), []);
  // general chat: no project, no project facts
  const g = newConversation(null);
  assert.equal(g.projectId, null);
  assert.equal(isGeneralChat(), true);
  assert.equal(chatProject(), null);
  assert.equal(projectContext('plan'), null);
  assert.deepEqual(searchMemory('plan'), []);
  assert.equal(listConversations().filter((c) => c.projectId === a.id).length, 1);
});
test('switching projects in the UI opens that project\'s latest chat; a model switch never moves the chat', () => {
  const x = createProject('Xray');
  const y = createProject('Yankee');
  switchProject(x.id);
  const cx = newConversation();
  appendMessage('user', 'chat in xray');
  switchProject(y.id, true);
  assert.notEqual(activeConversation()?.id, cx.id);
  switchConversation(cx.id);
  switchProject(y.id, false);
  assert.equal(activeConversation()?.id, cx.id);
});
test('older chats without a project behave as before and count as general for recall', async () => {
  const db = fakeDb();
  const msg = (t: string) => [{ role: 'user', text: t, at: '2026-01-01T00:00:00Z' }];
  await db.collection('conversations').insertOne({ _id: 'old', title: 'Old', updatedAt: '2026-01-02', messages: msg('the zebra migration plan needs more budget review') });
  await db.collection('conversations').insertOne({ _id: 'pa', title: 'PA', projectId: 'p-a', updatedAt: '2026-01-03', messages: msg('the zebra migration plan for project alpha is private') });
  const general = await recallPastConvos(db, 'zebra migration plan budget', '', 2, '');
  assert.match(general.note, /Old/);
  assert.doesNotMatch(general.note, /alpha/);
  const inA = await recallPastConvos(db, 'zebra migration plan alpha', '', 2, 'p-a');
  assert.match(inA.note, /alpha/);
  assert.doesNotMatch(inA.note, /budget review/);
});
