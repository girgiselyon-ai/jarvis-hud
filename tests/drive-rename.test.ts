// His item: rename, move and delete on Drive from chat. Renaming and moving inside JARVIS are free (R2),
// trashing still asks; a rename has to carry a real name and a real file id, never a guess.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDrive, DRIVE_ACTIONS } from '../api/_lib/drive.ts';

const ID = 'a'.repeat(20);

test('rename is a real action with its own validation', () => {
  assert.ok('rename' in DRIVE_ACTIONS, 'rename is declared');
  const ok = validateDrive('rename', { fileId: ID, name: 'Q3 report' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.args.name, 'Q3 report');
    assert.equal(ok.args.fileId, ID);
  }
  assert.equal(validateDrive('rename', { fileId: ID }).ok, false, 'a rename with no name is refused');
  assert.equal(validateDrive('rename', { name: 'x' }).ok, false, 'a rename with no file is refused');
  assert.equal(validateDrive('rename', { fileId: 'short', name: 'x' }).ok, false, 'a made-up id is refused');
});

test('move and trash keep their own validation, and trashing still needs a real id', () => {
  assert.equal(validateDrive('move', { fileId: ID, toFolderId: 'b'.repeat(20) }).ok, true);
  assert.equal(validateDrive('move', { fileId: ID }).ok, false);
  assert.equal(validateDrive('trash', { fileId: ID }).ok, true);
  assert.equal(validateDrive('trash', {}).ok, false);
});
