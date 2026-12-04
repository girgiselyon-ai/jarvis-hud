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
