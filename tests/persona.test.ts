import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const persona = readFileSync(new URL('../docs/persona-draft.md', import.meta.url), 'utf8');

test('persona draft names what JARVIS is and who made it', () => {
  assert.match(persona, /JARVIS Elyon Edition/);
  assert.match(persona, /Elyon and Lucy/);
});

test('persona draft never claims to be human or to be Elyon', () => {
  assert.doesNotMatch(persona, /i am (a )?human/i);
  assert.doesNotMatch(persona, /i am elyon/i);
  assert.doesNotMatch(persona, /أنا إنسان/);
  assert.doesNotMatch(persona, /أنا بشر/);
  assert.doesNotMatch(persona, /أنا إليون/);
  // The identity claim it makes is the honest one.
  assert.match(persona, /not a human/);
  assert.match(persona, /مش إنسان/);
});

test('persona draft carries no personal data: no phones, emails, links, dates or id numbers', () => {
  assert.doesNotMatch(persona, /\d{5,}/, 'no long digit runs (phones, ids, dates)');
  assert.doesNotMatch(persona, /@\w+\.\w+/, 'no email addresses');
  assert.doesNotMatch(persona, /https?:\/\//, 'no links');
  assert.doesNotMatch(persona, /\b(19|20)\d{2}\b/, 'no years');
});

test('persona draft is style and values only, and says so itself', () => {
  assert.match(persona, /style and values\s+only/i);
  assert.match(persona, /أسلوب وقيم/);
  // It must explicitly forbid sharing the owner's private life.
  assert.match(persona, /never shares or hints at Elyon's private memories/i);
});

test('the wired persona matches the approved doc exactly (no drift)', async () => {
  const { PERSONA_EN } = await import('../src/lib/persona.ts');
  const body = persona.split('---').slice(1).join('---');
  const re = /## (.+?) \/ [^\n]+\n\nEN:\n([\s\S]*?)\n\nAR:\n/g;
  const parts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) parts.push(`${m[1].trim()}. ${m[2].split('\n').map((l) => l.trim()).filter(Boolean).join(' ')}`);
  assert.equal(PERSONA_EN, parts.join(' '), 'src/lib/persona.ts is stale: run node scripts/build-persona.mjs');
});

test('the wired persona is in the chat system instruction', async () => {
  const { SYSTEM_INSTRUCTION } = await import('../api/chat.ts');
  const { PERSONA_EN } = await import('../src/lib/persona.ts');
  assert.ok(SYSTEM_INSTRUCTION.includes(PERSONA_EN));
  assert.doesNotMatch(SYSTEM_INSTRUCTION, /British wit/);
});
