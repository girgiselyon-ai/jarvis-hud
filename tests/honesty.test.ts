// Stage 13: honesty about uncertainty as behavior. The SOURCE line is parsed into
// structured data, and action claims are audited against the tool results that
// actually appear in the conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSourceLine, toolNamesIn, auditClaims, honestyPass, UNCERTAINTY_RULE } from '../api/_lib/honesty.ts';

test('the trailing SOURCE line is extracted and stripped from the visible text', () => {
  const r = parseSourceLine('The sky is blue because of Rayleigh scattering.\nSOURCE: general knowledge, not verified');
  assert.equal(r.text, 'The sky is blue because of Rayleigh scattering.');
  assert.equal(r.source, 'general knowledge, not verified');
  // No SOURCE line: text untouched, source null.
  const plain = parseSourceLine('Just a plain answer.');
  assert.equal(plain.text, 'Just a plain answer.');
  assert.equal(plain.source, null);
  // A SOURCE mention mid-text (not the final line) is left alone.
  const mid = parseSourceLine('SOURCE: web\nAnd here is more of the answer.');
  assert.equal(mid.source, null);
});

test('tool names are collected from functionResponse parts only', () => {
  const contents = [
    { role: 'user', parts: [{ text: 'save this' }] },
    { role: 'model', parts: [{ functionCall: { name: 'drive_save', args: {} } }] },
    { role: 'user', parts: [{ functionResponse: { name: 'drive_save', response: { status: 'executed' } } }] },
  ];
  assert.deepEqual(toolNamesIn(contents), ['drive_save']);
  assert.deepEqual(toolNamesIn([]), []);
  assert.deepEqual(toolNamesIn([{ role: 'user', parts: [{ text: 'hi' }] }]), []);
});

test('an action claim with no confirming tool result is flagged; a backed claim passes', () => {
  // "I saved the file" with no tools in the conversation: flagged.
  const flags = auditClaims('Done, I saved the file to your Drive.', []);
  assert.equal(flags.length, 1);
  assert.match(flags[0], /save/);
  // Same claim with a drive tool result in the conversation: no flag.
  assert.deepEqual(auditClaims('Done, I saved the file to your Drive.', ['drive_save']), []);
  // Arabic claims are audited too.
  assert.equal(auditClaims('تم، حفظت الملف', []).length, 1);
  assert.equal(auditClaims('تم، بعت الإيميل', []).length, 1);
  assert.deepEqual(auditClaims('تم، بعت الإيميل', ['gmail_send']), []);
  // A plain answer with no claims produces no flags.
  assert.deepEqual(auditClaims('The answer is 42.', []), []);
  // Uncertainty is never flagged.
  assert.deepEqual(auditClaims('مش متأكد، مفيش عندي معلومة مؤكدة', []), []);
});

test('honestyPass combines source extraction and the claim audit', () => {
  const contents = [{ role: 'user', parts: [{ functionResponse: { name: 'web_search', response: {} } }] }];
  const r = honestyPass('Based on the page, the price is $10.\nSOURCE: web page example.com', contents);
  assert.equal(r.text, 'Based on the page, the price is $10.');
  assert.equal(r.source, 'web page example.com');
  assert.deepEqual(r.flags, []);
  const bad = honestyPass('I deleted the old file.\nSOURCE: your words', []);
  assert.equal(bad.source, 'your words');
  assert.equal(bad.flags.length, 1);
});

test('the uncertainty rule demands a plain "not sure" and a named source', () => {
  assert.match(UNCERTAINTY_RULE, /not sure/);
  assert.match(UNCERTAINTY_RULE, /SOURCE:/);
  assert.match(UNCERTAINTY_RULE, /not verified/);
  assert.match(UNCERTAINTY_RULE, /Never invent/);
});
