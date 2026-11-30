import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fakedb.ts';
import { mcpAllow, mcpCall, mcpSave, mcpTools } from '../api/_lib/mcp.ts';

const reply = (body: any, headers: Record<string, string> = {}) => ({ ok: true, status: 200, headers: { get: (k: string) => headers[k.toLowerCase()] ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const fake = (calls: any[]) => async (_u: string, init: any) => {
  const m = JSON.parse(init.body);
  calls.push(m);
  if (m.method === 'initialize') return reply({ jsonrpc: '2.0', id: 1, result: {} }, { 'mcp-session-id': 's1' });
  if (m.method === 'tools/list') return reply('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'lookup', description: 'd' }, { name: 'danger', description: 'x' }] } }) + '\n');
  return reply({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'hello from tool' }] } });
};

test('save refuses non-https and key-looking authEnv', async () => {
  const db = fakeDb();
  assert.equal((await mcpSave(db, { id: 'a1', url: 'http://x.example' })).ok, false);
  assert.equal((await mcpSave(db, { id: 'a1', url: 'https://example.com/mcp', authEnv: 'sk-live-abc' })).ok, false);
});
test('calls need the allowlist, pass DLP, and return untrusted text', async () => {
  const db = fakeDb();
  assert.equal((await mcpSave(db, { id: 'demo', url: 'https://example.com/mcp' })).ok, true);
  const calls: any[] = [];
  assert.equal((await mcpCall(db, 'demo', 'lookup', {}, fake(calls) as any)).ok, false);
  assert.equal(calls.length, 0);
  await mcpAllow(db, 'demo', ['lookup']);
  const t: any = await mcpTools(db, 'demo', fake(calls) as any);
  assert.deepEqual(t.tools.map((x: any) => [x.name, x.allowed]), [['lookup', true], ['danger', false]]);
  const r: any = await mcpCall(db, 'demo', 'lookup', { q: 'react' }, fake(calls) as any);
  assert.equal(r.ok, true); assert.equal(r.untrusted, true); assert.equal(r.text, 'hello from tool');
  assert.equal((await mcpCall(db, 'demo', 'danger', {}, fake(calls) as any)).ok, false);
});
test('changing the URL clears the allowlist', async () => {
  const db = fakeDb();
  await mcpSave(db, { id: 'demo', url: 'https://example.com/mcp' });
  await mcpAllow(db, 'demo', ['lookup']);
  await mcpSave(db, { id: 'demo', url: 'https://example.org/mcp' });
  assert.deepEqual((await db.collection('mcp_servers').findOne({ _id: 'demo' })).allow, []);
});
