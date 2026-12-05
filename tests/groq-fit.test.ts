// The Groq request has to fit the model's per-request token allowance or the provider refuses it with 413
// before the model sees anything. These tests pin the fitter: what it gives up, in what order, and that what
// comes out is inside the allowance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitGroqBody, GROQ_TPM, approxTokens } from '../api/_lib/groq-fit.ts';

const system = 'rule '.repeat(2000); // 10,000 characters, the size of the real chat system block
const history = [{ role: 'user', content: 'hi there' }];
// The real set is 56 declarations; each is a name, a description and a JSON schema.
const tools = Array.from({ length: 56 }, (_, i) => ({ type: 'function', function: { name: `tool_${i}`, description: 'd'.repeat(600), parameters: { type: 'object', properties: {} } } }));

test('the real chat payload is fitted into an 8K model by dropping the tool declarations first', () => {
  const fit = fitGroqBody({ model: 'openai/gpt-oss-20b', system, history, tools, maxTokens: 900 });
  assert.deepEqual(fit.dropped, ['tool declarations']);
  assert.equal(fit.tools.length, 0);
  assert.equal(fit.limit, Math.floor(GROQ_TPM['openai/gpt-oss-20b'] * 0.75));
  assert.ok(fit.tokens <= fit.limit);
  // What the same request costs WITH the tools, which is what used to be sent: over the documented limit.
  const withTools = approxTokens(JSON.stringify([{ role: 'system', content: system }, ...history])) + approxTokens(JSON.stringify(tools)) + 900;
  assert.ok(withTools > GROQ_TPM['openai/gpt-oss-20b'], 'the unfitted payload must exceed the limit, or this test proves nothing');
});

test('a request that still does not fit loses the oldest turns and keeps the newest', () => {
  const long = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(2000) }));
  const fit = fitGroqBody({ model: 'openai/gpt-oss-20b', system: 'rules', history: long, tools: [], maxTokens: 900 });
  assert.ok(fit.tokens <= fit.limit);
  assert.ok(fit.dropped.includes('older turns'));
  assert.equal(fit.messages[0].role, 'system');
  assert.equal(fit.messages[fit.messages.length - 1].content.length, 2000);
});

test('a system block that alone is over the allowance is cut, and the result fits', () => {
  const fit = fitGroqBody({ model: 'openai/gpt-oss-safeguard-20b', system: 'y'.repeat(40000), history, tools: [], maxTokens: 900 });
  assert.equal(fit.limit, Math.floor(GROQ_TPM['openai/gpt-oss-safeguard-20b'] * 0.75));
  assert.ok(fit.dropped.includes('part of the system block'));
  assert.ok(fit.tokens <= fit.limit);
  assert.ok(fit.messages[0].content.length > 0);
});

test('a request that already fits is sent untouched', () => {
  const fit = fitGroqBody({ model: 'openai/gpt-oss-20b', system: 'rules', history, tools: [], maxTokens: 900 });
  assert.deepEqual(fit.dropped, []);
  assert.equal(fit.messages.length, 2);
});
