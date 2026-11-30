import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPasscode, hashRecovery, newRecoveryCode, recoveryNote, setupState,
  validateOwnerName, validatePasscode, verifyPasscode, verifyRecovery,
} from '../api/_lib/owner-setup';

test('a passcode is stored only as a salted scrypt hash', () => {
  const rec = hashPasscode('correct horse battery');
  assert.equal(rec.algo, 'scrypt');
  assert.match(rec.salt, /^[0-9a-f]{32}$/);
  assert.match(rec.hash, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(rec).includes('correct horse battery'), false);
});

test('the same passcode hashes differently every time (fresh salt)', () => {
  const a = hashPasscode('same passcode here');
  const b = hashPasscode('same passcode here');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
});

test('verification accepts the right passcode and rejects everything else', () => {
  const rec = hashPasscode('my own long passcode');
  assert.equal(verifyPasscode('my own long passcode', rec), true);
  assert.equal(verifyPasscode('my own long passcod', rec), false);
  assert.equal(verifyPasscode('', rec), false);
  assert.equal(verifyPasscode('my own long passcode', { algo: 'scrypt', salt: '', hash: '' }), false);
  assert.equal(verifyPasscode('my own long passcode', { algo: 'md5' as never, salt: rec.salt, hash: rec.hash }), false);
});

test('passcode rules reject short, weak and repeated passcodes', () => {
  assert.match(validatePasscode('short') ?? '', /at least 8/);
  assert.match(validatePasscode('password') ?? '', /too common/);
  assert.match(validatePasscode('aaaaaaaa') ?? '', /repeated/);
  assert.equal(validatePasscode('a good passphrase'), null);
});

test('owner name rules accept real names and reject junk', () => {
  assert.equal(validateOwnerName('Girgis'), null);
  assert.equal(validateOwnerName('أحمد'), null);
  assert.equal(validateOwnerName("Mary O'Neil"), null);
  assert.match(validateOwnerName('x') ?? '', /at least 2/);
  assert.match(validateOwnerName('a'.repeat(41)) ?? '', /at most 40/);
  assert.match(validateOwnerName('bad<script>') ?? '', /letters, numbers/);
});

test('first run is detected from the absence of an owner record', () => {
  assert.equal(setupState(null), 'needs_setup');
  assert.equal(setupState({}), 'needs_setup');
  assert.equal(setupState({ name: 'Girgis' }), 'needs_setup');
  const ready = { name: 'Girgis', passcode: hashPasscode('a good passphrase') };
  assert.equal(setupState(ready), 'ready');
});

test('a recovery code verifies once hashed, and case/space do not matter', () => {
  const code = newRecoveryCode();
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const stored = hashRecovery(code);
  assert.equal(verifyRecovery(code, stored), true);
  assert.equal(verifyRecovery(code.toLowerCase(), stored), true);
  assert.equal(verifyRecovery(` ${code} `, stored), true);
  assert.equal(verifyRecovery('AAAA-BBBB-CCCC-DDDD', stored), false);
  assert.equal(verifyRecovery(code, ''), false);
});

test('recovery codes are unique and the note promises no hidden bypass', () => {
  const codes = new Set(Array.from({ length: 50 }, () => newRecoveryCode()));
  assert.equal(codes.size, 50);
  const note = recoveryNote();
  assert.match(note, /only as a hash/);
  assert.match(note, /no hidden bypass/);
});

test('an instance with a server passcode never shows first-run setup', async () => {
  const { needsSetup } = await import('../api/_lib/owner-setup');
  assert.equal(needsSetup(null, true), false);
  assert.equal(needsSetup(null, false), true);
  assert.equal(needsSetup({ name: 'Girgis', passcode: hashPasscode('a good passphrase') }, false), false);
});
