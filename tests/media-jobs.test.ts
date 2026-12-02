import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newStore, propose, approve, dispatch, cancel, validateBytes, CAPABILITIES } from '../api/_lib/media-jobs';

test('there is no mock capability: nothing in the catalog can simulate a result', () => {
  assert.ok(CAPABILITIES.length >= 6);
  assert.ok(CAPABILITIES.every((c) => !('mock' in c)));
  assert.ok(CAPABILITIES.every((c) => !c.id.startsWith('mock-')));
  assert.equal(propose(newStore(), 'u1', 'mock-image', { prompt: 'x' }).ok, false); // removed id is unknown, not runnable
});

test('unconnected providers fail closed: no spend, honest not-connected state', async () => {
  const s = newStore(10); const p = propose(s, 'u1', 'gemini-3.1-flash-lite-image', { prompt: 'x' }); assert.ok(p.ok); if (!p.ok) return;
  assert.equal(p.job.estimateUsd, 0.0336);
  assert.equal(p.job.state, 'WAITING_APPROVAL');
  assert.equal((await dispatch(s, 'u1', p.job.id)).ok, false);                  // not approved
  assert.equal(approve(s, 'u1', p.job.id, 'wrong-hash', 1).ok, false);           // wrong payload
  assert.equal(approve(s, 'u2', p.job.id, p.job.payloadHash, 1).ok, false);      // other owner
  assert.equal(approve(s, 'u1', p.job.id, p.job.payloadHash, 0.01).ok, false);   // ceiling below estimate
  assert.ok(approve(s, 'u1', p.job.id, p.job.payloadHash, 0.25).ok);
  const d = await dispatch(s, 'u1', p.job.id); assert.ok(d.ok); if (d.ok) { assert.equal(d.job.state, 'FAILED'); assert.match(d.job.error!, /not connected/); assert.equal(d.job.spentUsd, 0); }
  assert.equal((await dispatch(s, 'u2', p.job.id)).ok, false);
  assert.equal(s.reserved.size, 0, 'a failed closed job reserves no budget');
});
test('unpriced provider cannot be approved; planned video is refused at proposal', () => {
  const s = newStore(); const p = propose(s, 'u1', 'openai-gpt-image-1-mini', { prompt: 'x' }); assert.ok(p.ok);
  if (p.ok) assert.equal(approve(s, 'u1', p.job.id, p.job.payloadHash, 5).ok, false);
  assert.equal(propose(s, 'u1', 'real-video', { prompt: 'x', seconds: 5 }).ok, false);
});
test('input limits and cancel', () => {
  const s = newStore();
  for (const bad of [{ prompt: '' }, { prompt: 'x', count: 9 }, { prompt: 'x', width: 9000 }]) assert.equal(propose(s, 'u1', 'free-image', bad as any).ok, false);
  assert.equal(propose(s, 'u1', 'real-video', { prompt: 'x' }).ok, false);
  const p = propose(s, 'u1', 'free-image', { prompt: 'a red circle', width: 64, height: 64 }); assert.ok(p.ok); if (!p.ok) return;
  assert.equal(p.job.estimateUsd, 0);
  assert.ok(cancel(s, 'u1', p.job.id).ok); assert.equal(s.jobs.get(p.job.id)!.state, 'CANCELLED');
});
test('byte validation rejects a mismatched type, and nothing in the catalog claims to be AVAILABLE', () => {
  assert.ok(validateBytes('image', 'image/png', new Uint8Array([1, 2, 3])));
  assert.ok(CAPABILITIES.every((c) => c.availability !== 'AVAILABLE'), 'unconnected means unconnected: nothing pretends it can run');
});

import { mediaQuote, mediaRun, mediaCatalog } from '../api/_lib/media-jobs';
test('stateless run needs the exact quoted hash and a ceiling, and fails closed when unconnected', async () => {
  const q = mediaQuote('free-image', { prompt: 'x', width: 32, height: 32 }); assert.ok(q.ok); if (!q.ok) return;
  assert.equal(q.estimateUsd, 0);
  assert.equal((await mediaRun('u', 'free-image', { prompt: 'x', width: 32, height: 32 }, 'bad', 0)).ok, false);
  assert.equal((await mediaRun('u', 'free-image', { prompt: 'changed', width: 32, height: 32 }, q.payloadHash, 0)).ok, false);
  const r = await mediaRun('u', 'free-image', { prompt: 'x', width: 32, height: 32 }, q.payloadHash, 0);
  assert.ok(r.ok && r.job.state === 'FAILED' && r.job.spentUsd === 0 && r.job.result === null);
  const g = await mediaRun('u', 'gemini-3.1-flash-lite-image', { prompt: 'x' }, (mediaQuote('gemini-3.1-flash-lite-image', { prompt: 'x' }) as any).payloadHash, 0.25);
  assert.ok(g.ok && g.job.state === 'FAILED' && g.job.spentUsd === 0);
  assert.equal(mediaCatalog().length, CAPABILITIES.length);
  assert.ok(mediaCatalog().every((c) => !('mock' in c)));
});
