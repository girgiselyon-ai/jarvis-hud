import test from 'node:test';
import assert from 'node:assert/strict';
import { languageDirective } from '../api/chat.ts';
import { appendMessage, newConversation, recentTurns, pageAlreadyRead } from '../src/lib/projects.ts';

const u = (t: string) => ({ role: 'user', parts: [{ text: t }] });
const m = (t: string) => ({ role: 'model', parts: [{ text: t }] });
test('language is decided in code from the last real user message', () => {
  assert.match(languageDirective([u('check https://x.com is there a phone number ?')]), /English/);
  assert.match(languageDirective([u('ازيك عامل ايه')]), /Egyptian Arabic/);
  const arabicPage = '[AUTO-CONTINUE: He approved reading https://x.com/. <<<PAGE TEXT\nمرحبا بكم في موقعنا للغوص\nPAGE TEXT>>>]';
  assert.match(languageDirective([u('is there a phone number?'), m('ok'), u(arabicPage)]), /English/);
  assert.match(languageDirective([u('كلمني'), m('x'), u('thanks, what is the price')]), /English/);
  assert.equal(languageDirective([]), '');
});
test('a read page stays in the history past 12 messages and keeps more than 2000 characters', () => {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  (globalThis as any).window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} };
  (globalThis as any).fetch = async () => ({ ok: false, json: async () => ({}) });
  newConversation();
  const tail = 'PHONE +20 100 000 0000';
  appendMessage('user', `[AUTO-CONTINUE: He approved reading https://x.com/. <<<PAGE TEXT\n${'a'.repeat(5000)} ${tail}\nPAGE TEXT>>>]`);
  for (let i = 0; i < 14; i++) appendMessage(i % 2 ? 'jarvis' : 'user', `msg ${i}`);
  const turns = recentTurns();
  const page = turns.find((t) => t.parts[0].text.includes('<<<PAGE TEXT'));
  assert.ok(page, 'page note missing from the history');
  assert.ok(page!.parts[0].text.includes(tail), 'page text was cut');
  assert.equal(pageAlreadyRead('https://x.com'), true);
  assert.equal(pageAlreadyRead('https://x.com/'), true);
  assert.equal(pageAlreadyRead('https://x.com/contact'), false);
  assert.equal(pageAlreadyRead('https://other.com/'), false);
});
