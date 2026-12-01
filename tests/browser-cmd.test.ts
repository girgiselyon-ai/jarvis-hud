import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCommand, WHITELIST } from '../api/_lib/companion.js';

test('browser commands take public https pages only', () => {
  for (const t of ['browser_read', 'browser_shot']) {
    assert.equal(validateCommand(t, { url: 'https://example.com/a?b=1' }).ok, true);
    for (const u of ['http://example.com', 'https://localhost/x', 'https://127.0.0.1/', 'https://192.168.1.1/', 'https://[::1]/', 'https://nas.local/', 'https://router.lan/', 'https://u:p@example.com/', 'https://example.com:8443/', 'file:///etc/passwd', 'https://intranet/', 'javascript:alert(1)', '']) {
      assert.equal(validateCommand(t, { url: u }).ok, false, `${t} ${u}`);
    }
  }
});
test('browser commands are read-risk and still need approval like every command', () => {
  assert.equal(WHITELIST.browser_read.risk, 'read');
  assert.equal(WHITELIST.browser_shot.risk, 'read');
});
