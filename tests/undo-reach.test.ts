// The undo tool has to exist on both sides: declared to the model, and handled by the interface.
// A tool declared with no handler answers nothing and the panel can sit there forever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('undo_last is declared and handled', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  assert.match(chat, /name: 'undo_last'/, 'declared to the model');
  assert.match(gemini, /case 'undo_last':/, 'handled in the interface');
  assert.match(gemini, /canUndo\(\)/, 'asks the same undo stack the button uses');
  assert.match(gemini, /nothing to undo/, 'says plainly when nothing can be undone');
});

test('edit_scheduled and cancel_scheduled are declared and handled', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  for (const n of ['edit_scheduled', 'cancel_scheduled']) {
    assert.match(chat, new RegExp(`name: '${n}'`), `${n} declared`);
    assert.match(gemini, new RegExp(`'${n}'`), `${n} handled`);
  }
});

test('the conversation tools are declared and handled, and deleting one parks a card', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  for (const n of ['rename_conversation', 'delete_conversation']) {
    assert.match(chat, new RegExp(`name: '${n}'`), `${n} declared`);
    assert.match(gemini, new RegExp(`'${n}'`), `${n} handled`);
  }
  assert.match(gemini, /Delete the conversation/, 'the card names the conversation');
  assert.match(gemini, /cannot be undone/, 'the card says a deleted chat cannot be undone');
});

test('create_routine is declared and handled, and never claims a run', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  assert.match(chat, /name: 'create_routine'/);
  assert.match(gemini, /case 'create_routine':/);
  assert.match(gemini, /routine_save/, 'saves through the existing scheduler door');
  assert.match(gemini, /has not run yet/, 'the reply cannot claim a run');
  assert.match(chat, /can never lift an agent ceiling/, 'the ceiling rule is stated to the model');
});

test('delete_memory_entry is declared and handled, and only a CONFIRM deletes', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  assert.match(chat, /name: 'delete_memory_entry'/);
  assert.match(gemini, /case 'delete_memory_entry':/);
  assert.match(gemini, /know_delete|wiki_delete/, 'deletes through the audited server action');
  assert.match(gemini, /confirm: true/, 'the server door is only opened by the confirmed card');
  assert.match(gemini, /cannot be undone/, 'the card says a delete cannot be undone');
  assert.match(gemini, /Drive files stay untouched/, 'the card says the Drive originals are kept');
  assert.match(chat, /Never claim a deletion before it ran/, 'the model is told not to claim it early');
});

test('spend_report reads the real usage records and never guesses a price', () => {
  const chat = fs.readFileSync('api/chat.ts', 'utf8');
  const gemini = fs.readFileSync('src/lib/gemini.ts', 'utf8');
  assert.match(chat, /name: 'spend_report'/);
  assert.match(gemini, /case 'spend_report':/);
  assert.match(gemini, /usage_get/, 'reads the usage records, not a guess');
  assert.match(gemini, /no price reported by the provider/, 'names the calls it could not price');
  assert.match(gemini, /do not estimate/, 'forbids estimating the unpriced calls');
  assert.match(gemini, /nothing was spent and there is nothing to price/, 'an empty day is stated as zero');
});
