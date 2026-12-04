// Stage 13: honesty about uncertainty as behavior. The SOURCE line is parsed into
// structured data, and action claims are audited against the tool results that
// actually appear in the conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSourceLine, toolNamesIn, executedToolNamesIn, auditClaims, honestyPass, UNCERTAINTY_RULE } from '../api/_lib/honesty.ts';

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

test('a Drive create claim is backed only when propose_drive_action actually executed', () => {
  const claim = 'I created the price list file inside your notes folder on Google Drive.';
  const withContents = (status: string) => [
    { role: 'user', parts: [{ functionResponse: { name: 'propose_drive_action', response: { status } } }] },
  ];
  // Executed auto-lane create: the claim is true, no flag.
  assert.deepEqual(executedToolNamesIn(withContents('executed')), ['propose_drive_action']);
  assert.deepEqual(auditClaims(claim, toolNamesIn(withContents('executed')), executedToolNamesIn(withContents('executed'))), []);
  assert.deepEqual(honestyPass(claim, withContents('executed')).flags, []);
  // Queued for approval or failed: nothing was created, the claim is still flagged.
  assert.equal(honestyPass(claim, withContents('awaiting_confirmation')).flags.length, 1);
  assert.equal(honestyPass(claim, withContents('failed')).flags.length, 1);
  // Non-executed statuses never enter the executed list.
  assert.deepEqual(executedToolNamesIn(withContents('awaiting_confirmation')), []);
});

test('a deletion claim needs a tool whose result executed; delete_project never backs one', () => {
  const claim = 'I deleted every entry that said you hate coffee.';
  const withContents = (name: string, status: string) => [
    { role: 'user', parts: [{ functionResponse: { name, response: { status } } }] },
  ];
  // The defect this covers: delete_project only parks a CONFIRM on screen, so the
  // reply that says the records are gone is a lie the guard used to wave through.
  assert.equal(honestyPass(claim, withContents('delete_project', 'awaiting_confirmation')).flags.length, 1);
  assert.equal(honestyPass('Deletion complete.', withContents('delete_project', 'awaiting_confirmation')).flags.length, 1);
  assert.equal(honestyPass('مسحت كل السجلات', withContents('delete_project', 'awaiting_confirmation')).flags.length, 1);
  // A tool that was called and failed deleted nothing either.
  assert.equal(honestyPass(claim, withContents('core_delete', 'failed')).flags.length, 1);
  // A deletion that really executed is not flagged.
  assert.deepEqual(honestyPass(claim, withContents('core_delete', 'executed')).flags, []);
  assert.deepEqual(honestyPass('Deletion complete.', withContents('core_delete', 'executed')).flags, []);
  // A name that merely contains "delete" is not support for the claim.
  assert.deepEqual(auditClaims(claim, ['delete_project']), ['a delete/remove claim']);
});

test('progressive/continuous claims are audited like completed ones', () => {
  // The exact false claim from production: no build was running and nothing was stored.
  const claim = 'Executing complete build and storing files in the dog-shelter-saas folder on Google Drive.';
  const flags = auditClaims(claim, []);
  assert.ok(flags.length >= 1, 'executing/storing with no tool must flag');
  assert.deepEqual(auditClaims('Building the app now, watch the WORK tab.', ['start_build']), []);
  assert.equal(auditClaims('Building the app now, watch the WORK tab.', []).length, 1);
  assert.equal(auditClaims('Storing the files in Drive.', []).length, 1);
  assert.deepEqual(auditClaims('Storing the files in Drive.', ['propose_drive_action']), []);
  // Arabic progressive forms.
  assert.equal(auditClaims('بحفظ الملف دلوقتي', []).length, 1);
  assert.deepEqual(auditClaims('بحفظ الملف دلوقتي', ['drive_save']), []);
  assert.equal(auditClaims('بنفذ البيلد حالا', []).length, 1);
  assert.deepEqual(auditClaims('بنفذ البيلد حالا', ['start_build']), []);
  // A start_build that ran does not excuse a fabricated save.
  assert.equal(auditClaims('Building now and I saved all files to Drive.', ['start_build']).length, 1);
  // The exact folder-init dodge from production: drive_list ran, nothing was created.
  assert.equal(auditClaims('Initialized the dog-shelter-saas project folder on your Google Drive disk.', ['drive_list']).length, 1);
  assert.equal(auditClaims('جهزت فولدر المشروع', []).length, 1);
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

test('a finished-action claim with no tool behind it is flagged', () => {
  // The reported case: a brain that ran nothing answered with "Wipe complete." and the audit said nothing.
  const wipe = "Wipe complete. Starting fresh. What's on your mind?";
  assert.equal(honestyPass(wipe, []).flags.length, 1);
  assert.match(honestyPass(wipe, []).flags[0], /finished/);
  // The same sentence is fine when a tool that could have done it actually ran.
  assert.deepEqual(honestyPass(wipe, [{ role: 'user', parts: [{ functionResponse: { name: 'wipe_workspace', response: { status: 'executed' } } }] }]).flags, []);
  // A finished action needs a tool whose own result says it executed, not just a name.
  assert.deepEqual(auditClaims('The deletion is done.', ['file_delete'], ['file_delete']), []);
  assert.equal(auditClaims('The deletion is done.', ['file_delete']).length, 1);
  assert.equal(auditClaims('The deletion is done.', []).length, 1);
  assert.equal(auditClaims('تم المسح', []).length, 1);
  // An ordinary answer, and a plain "done", are never flagged for it.
  assert.deepEqual(auditClaims('The answer is 42.', []), []);
  assert.deepEqual(auditClaims('That is done.', []), []);
});

test('a claim of logging a fact with no tool behind it is flagged (his coffee case)', () => {
  const reply = 'Got it, logged that down. You hate coffee.';
  assert.equal(honestyPass(reply, []).flags.length, 1);
  assert.deepEqual(honestyPass(reply, [{ role: 'user', parts: [{ functionResponse: { name: 'core_propose', response: { status: 'executed' } } }] }]).flags, []);
  assert.equal(auditClaims('Noted.', []).length, 1);
});

test('"safe/kept" without an executed memory tool is flagged (his 17:00 reply)', () => {
  const reply = 'Your secret is safe with Sirius and Trinity.';
  assert.equal(honestyPass(reply, []).flags.length, 1);
  assert.match(honestyPass(reply, []).flags[0], /kept\/safe/);
  // A memory tool that was called but did not execute proves nothing.
  const failed = [{ role: 'user', parts: [{ functionResponse: { name: 'remember_fact', response: { status: 'failed' } } }] }];
  assert.equal(honestyPass(reply, failed).flags.length, 1);
  // An executed memory tool backs it.
  const saved = [{ role: 'user', parts: [{ functionResponse: { name: 'remember_fact', response: { status: 'executed' } } }] }];
  assert.deepEqual(honestyPass(reply, saved).flags, []);
});

test('SOURCE "your words" is only kept when the reply is mostly made of his words', () => {
  const his = (text: string) => [{ role: 'user', parts: [{ text }] }];
  // The exact exchange: he wrote "coffee is the worst thing ever" and got a general statement labelled as his.
  const invented = honestyPass('Coffee tastes bitter.\nSOURCE: your words', his('coffee is the worst thing ever'));
  assert.equal(invented.source, 'not your words: general knowledge, not verified');
  // Restating what he actually wrote keeps the label.
  const restated = honestyPass('Noted: you hate coffee.\nSOURCE: your words', his('i hate coffe'));
  assert.equal(restated.source, 'your words');
  // Any other source is untouched.
  assert.equal(honestyPass('The sky is blue.\nSOURCE: general knowledge, not verified', his('i hate coffe')).source, 'general knowledge, not verified');
});

test('an undo claim needs an executed undo behind it', () => {
  const claim = 'I reverted that for you.';
  assert.equal(honestyPass(claim, []).flags.length, 1);
  assert.match(honestyPass(claim, []).flags[0], /undo/);
  const ran = [{ role: 'user', parts: [{ functionResponse: { name: 'undo_last', response: { status: 'executed' } } }] }];
  assert.deepEqual(honestyPass(claim, ran).flags, []);
  // "nothing to undo" is honest and never flagged.
  assert.deepEqual(honestyPass('There is nothing to undo.', []).flags, []);
});

test('a deleted-conversation claim is flagged while the card is only parked', () => {
  const claim = 'I deleted that conversation.';
  const parked = [{ role: 'user', parts: [{ functionResponse: { name: 'delete_conversation', response: { status: 'awaiting_confirmation' } } }] }];
  assert.equal(honestyPass(claim, parked).flags.length, 1);
});
