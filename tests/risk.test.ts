import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTool } from '../api/_lib/risk.ts';
import { providerOf, limitHeaders, summarize } from '../api/_lib/limits.ts';

test('risk levels: reads pass, writes ask, money and deletion are blocked', () => {
  for (const n of ['search_docs', 'get_issue', 'list_repos']) assert.equal(classifyTool(n), 'READ');
  for (const n of ['create_issue', 'update_page', 'send_message']) assert.equal(classifyTool(n), 'WRITE');
  for (const n of ['delete_file', 'remove_user', 'make_payment', 'buy_item', 'transfer_funds', 'create_checkout']) assert.equal(classifyTool(n), 'BLOCKED');
  assert.equal(classifyTool('something_odd'), 'WRITE');
});
test('limits: provider by host and rate-limit headers only', () => {
  assert.equal(providerOf('https://api.groq.com/openai/v1/chat/completions'), 'groq');
  assert.equal(providerOf('https://example.com/x'), null);
  const h = new Headers({ 'x-ratelimit-remaining-requests': '12', 'x-ratelimit-limit-requests': '14400', 'authorization': 'secret', 'content-type': 'x' });
  const hd = limitHeaders(h);
  assert.deepEqual(Object.keys(hd).sort(), ['x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests']);
  const s = summarize(hd);
  assert.equal(s.reqLeft, 12);
  assert.equal(s.reqLimit, 14400);
  assert.equal(s.tokLeft, null);
});
