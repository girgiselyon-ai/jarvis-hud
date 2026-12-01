import test from 'node:test';
import assert from 'node:assert/strict';
import { parseModelList } from '../api/_lib/brain';

test('gemini list keeps only generateContent models and strips the models/ prefix', () => {
  const r = parseModelList('gemini', { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] }] });
  assert.deepEqual(r, ['gemini-2.5-flash']);
});
test('openai-style list is deduped and sorted', () => {
  assert.deepEqual(parseModelList('groq', { data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }] }), ['a', 'b']);
  assert.deepEqual(parseModelList('openai', {}), []);
});
