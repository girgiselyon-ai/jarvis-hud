/** Stage C browser capability: page reads go through provider-native tools first
 *  (Gemini URL context, Claude web_fetch) in ORDER, then the direct fetch fallback. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webFetch, browserOrder } from '../api/_lib/web.js';
import { fakeDb } from './fakedb.js';

type Doc = Record<string, any>;
const realFetch = globalThis.fetch;

function mockFetch(handlers: Array<{ match: RegExp; body: any; status?: number }>): Array<string> {
  const calls: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    const u = String(url);
    calls.push(u);
    for (const h of handlers) {
      if (h.match.test(u)) {
        return new Response(JSON.stringify(h.body), { status: h.status ?? 200, headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response('<html><head><title>Direct</title></head><body>direct page text</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  }) as any;
  return calls;
}
const restore = () => { globalThis.fetch = realFetch; };

function db(withKeys: string[] = []): any {
  const d = fakeDb();
  // web gate counters start empty; no keys saved -> providers skipped unless env set
  void withKeys;
  return d;
}

test('browserOrder puts saved ORDER first, then the declared default', async () => {
  const d = fakeDb();
  d.collection('net_policy').rows.push({ _id: 'ladder', order: ['anthropic', 'groq', 'gemini'] });
  assert.deepEqual(await browserOrder(d), ['anthropic', 'gemini']);
  assert.deepEqual(await browserOrder(fakeDb()), ['gemini', 'anthropic']);
});

test('Gemini URL context reads the page when a Gemini key exists', async () => {
  const prev = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gk-test';
  const calls = mockFetch([
    { match: /generativelanguage\.googleapis\.com/, body: { candidates: [{ content: { parts: [{ text: 'page content from gemini' }] } }] } },
  ]);
  try {
    const r = await webFetch(db(), 'https://example.com/page');
    assert.equal(r.ok, true);
    assert.match(r.text ?? '', /page content from gemini/);
    assert.match(r.engine ?? '', /Gemini URL context/);
    assert.ok(calls.some((u) => /url|generateContent/.test(u)));
    const audits: Doc[] = (await (db as any), []);
    void audits;
  } finally {
    restore();
    if (prev === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prev;
  }
});

test('Gemini failure falls through to Claude web_fetch, then direct fetch', async () => {
  const prevG = process.env.GEMINI_API_KEY;
  const prevA = process.env.ANTHROPIC_API_KEY;
  process.env.GEMINI_API_KEY = 'gk-test';
  process.env.ANTHROPIC_API_KEY = 'ak-test';
  mockFetch([
    { match: /generativelanguage\.googleapis\.com/, body: { error: 'bad' }, status: 500 },
    { match: /api\.anthropic\.com/, body: { content: [{ type: 'text', text: 'page content from claude' }] } },
  ]);
  try {
    const r = await webFetch(db(), 'https://example.com/page');
    assert.equal(r.ok, true);
    assert.match(r.text ?? '', /page content from claude/);
    assert.match(r.engine ?? '', /Claude web_fetch/);
  } finally {
    restore();
    if (prevG === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevG;
    if (prevA === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prevA;
  }
});

test('all providers failing falls back to the direct fetch', async () => {
  const prevG = process.env.GEMINI_API_KEY;
  const prevA = process.env.ANTHROPIC_API_KEY;
  process.env.GEMINI_API_KEY = 'gk-test';
  process.env.ANTHROPIC_API_KEY = 'ak-test';
  mockFetch([
    { match: /generativelanguage\.googleapis\.com/, body: {}, status: 500 },
    { match: /api\.anthropic\.com/, body: {}, status: 500 },
  ]);
  try {
    const r = await webFetch(db(), 'https://example.com/page');
    assert.equal(r.ok, true);
    assert.match(r.text ?? '', /direct page text/);
    assert.equal(r.engine, undefined);
  } finally {
    restore();
    if (prevG === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevG;
    if (prevA === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prevA;
  }
});

test('without any provider key the direct fetch runs and no provider is called', async () => {
  const prevG = process.env.GEMINI_API_KEY;
  const prevA = process.env.ANTHROPIC_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const calls = mockFetch([]);
  try {
    const r = await webFetch(db(), 'https://example.com/page');
    assert.equal(r.ok, true);
    assert.match(r.text ?? '', /direct page text/);
    assert.ok(!calls.some((u) => /googleapis|anthropic/.test(u)));
  } finally {
    restore();
    if (prevG !== undefined) process.env.GEMINI_API_KEY = prevG;
    if (prevA !== undefined) process.env.ANTHROPIC_API_KEY = prevA;
  }
});
