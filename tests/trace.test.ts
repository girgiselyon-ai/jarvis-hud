import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeTurnId, traceEvent, tracePush, traceGet, traceList } from '../api/_lib/trace.ts';

/** Minimal in-memory Mongo stand-in for the chat_traces collection. */
function fakeDb() {
  const docs = new Map<string, any>();
  const col = {
    async updateOne(filter: any, update: any, opts: any) {
      const id = filter._id;
      const cur = docs.get(id) ?? { _id: id, events: [] };
      if (!docs.has(id) && !opts?.upsert) return { modifiedCount: 0 };
      if (update.$setOnInsert && !docs.has(id)) Object.assign(cur, update.$setOnInsert);
      if (update.$set) Object.assign(cur, update.$set);
      if (update.$push?.events?.$each) cur.events = [...cur.events, ...update.$push.events.$each];
      docs.set(id, cur);
      return { modifiedCount: 1 };
    },
    find(_q: any, _o?: any) {
      const arr = [...docs.values()];
      const chain = {
        sort: () => chain,
        skip: (n: number) => { chain._skip = n; return chain; },
        limit: (n: number) => { chain._limit = n; return chain; },
        toArray: async () => arr.slice(chain._skip ?? 0, (chain._skip ?? 0) + (chain._limit ?? arr.length)),
        _skip: 0, _limit: 0,
      };
      return chain;
    },
    async findOne(q: any) { return docs.get(q._id) ?? null; },
    async deleteMany(q: any) { for (const id of q._id.$in) docs.delete(id); return { deletedCount: 1 }; },
  };
  return { collection: () => col, docs };
}

test('turn ids are sanitized; bad ids skip tracing silently', () => {
  assert.equal(sanitizeTurnId('t-abc123-x7'), 't-abc123-x7');
  assert.equal(sanitizeTurnId('T-ABC123-X7'), 't-abc123-x7');
  assert.equal(sanitizeTurnId(''), '');
  assert.equal(sanitizeTurnId('x'), '');
  assert.equal(sanitizeTurnId('../../etc/passwd; drop table'), '');
});

test('trace events keep whitelisted metadata only - content keys are dropped', () => {
  const e = traceEvent('candidate_attempt', { provider: 'gemini', model: 'flash', ok: true, status: 200, ms: 812.4, text: 'SECRET PROMPT TEXT', prompt: 'shh' });
  assert.equal(e.step, 'candidate_attempt');
  assert.equal(e.provider, 'gemini');
  assert.equal(e.ms, 812);
  assert.equal('text' in e, false, 'no content key survives');
  assert.equal('prompt' in e, false);
});

test('unknown steps become error events, never stored as-is', () => {
  const e = traceEvent('leak_everything', { detail: 'x'.repeat(500) });
  assert.equal(e.step, 'error');
  assert.match(String(e.where), /unknown step/);
  assert.equal('detail' in e, false);
});

test('a full turn trace round-trips: intake to reply, marked done', async () => {
  const db = fakeDb();
  await tracePush(db, 't-turn-1', [traceEvent('intake', { chars: 42, images: 0, stream: true, round: 0 })]);
  await tracePush(db, 't-turn-1', [traceEvent('brain_selected', { brain: 'gemini', kind: 'real' }), traceEvent('candidate_attempt', { provider: 'gemini', model: 'flash', ok: true, status: 200, ms: 300 })]);
  await tracePush(db, 't-turn-1', [traceEvent('tool', { name: 'web_search', status: 'executed', ms: 900, round: 0 }), traceEvent('reply_sent', { chars: 500, ms: 2100 })], true);
  const list = await traceList(db);
  assert.equal(list.length, 1);
  assert.equal(list[0].done, true);
  assert.deepEqual(list[0].events.map((e: any) => e.step), ['intake', 'brain_selected', 'candidate_attempt', 'tool', 'reply_sent']);
  const blob = JSON.stringify(list[0]);
  assert.equal(blob.includes('SECRET'), false);
});

test('the store keeps only the newest 50 traces', async () => {
  const db = fakeDb();
  for (let i = 0; i < 55; i++) await tracePush(db, `t-keep-${String(i).padStart(3, '0')}`, [traceEvent('intake', { chars: i })], true);
  const list = await traceList(db, 20);
  assert.ok(list.length <= 20);
  assert.ok(db.docs.size <= 50, `expected cap, got ${db.docs.size}`);
});

test('tracing never throws, even on a broken db', async () => {
  await tracePush(null, 't-x-any', [traceEvent('intake')]);
  const badDb = { collection: () => { throw new Error('db down'); } };
  await tracePush(badDb, 't-x-any', [traceEvent('intake')]);
  assert.deepEqual(await traceList(badDb), []);
});

test('one turn keeps its own tool events, metadata only', async () => {
  const db = fakeDb();
  await tracePush(db, 't-abc123', [
    traceEvent('tool', { name: 'drive_list', status: 'executed', ms: 120, round: 0 }),
    traceEvent('brain_selected', { brain: 'gemini', kind: 'standard' }),
    traceEvent('tool', { name: 'drive_read', status: 'failed', ms: 40, round: 1 }),
  ], true);
  const got: any = await traceGet(db, 't-abc123');
  assert.equal(got.done, true);
  assert.deepEqual(got.tools, [
    { name: 'drive_list', status: 'executed', ms: 120, round: 0 },
    { name: 'drive_read', status: 'failed', ms: 40, round: 1 },
  ]);
  assert.equal(await traceGet(db, 't-nosuch1'), null);
});
