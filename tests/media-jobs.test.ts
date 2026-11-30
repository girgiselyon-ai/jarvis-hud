import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newStore, propose, approve, dispatch, cancel, validateBytes, CAPABILITIES } from '../api/_lib/media-jobs';

const P = { prompt: 'a red circle', width: 64, height: 64 };
test('mock image runs only after exact-payload approval and validates as PNG', async () => {
  const s = newStore(); const p = propose(s, 'u1', 'mock-image', P); assert.ok(p.ok); if (!p.ok) return;
  assert.equal(p.job.state, 'WAITING_APPROVAL');
  assert.equal((await dispatch(s, 'u1', p.job.id)).ok, false);                  // not approved
  assert.equal(approve(s, 'u1', p.job.id, 'wrong-hash', 1).ok, false);           // wrong payload
  assert.equal(approve(s, 'u2', p.job.id, p.job.payloadHash, 1).ok, false);      // other owner
  assert.ok(approve(s, 'u1', p.job.id, p.job.payloadHash, 0).ok);
  const d = await dispatch(s, 'u1', p.job.id); assert.ok(d.ok && d.job.state === 'SUCCEEDED' && d.job.result?.mime === 'image/png');
  const again = await dispatch(s, 'u1', p.job.id); assert.ok(again.ok && again.job.result?.sha256 === (d as any).job.result.sha256); // retry, same job
  assert.equal((await dispatch(s, 'u2', p.job.id)).ok, false);
});
test('real providers are never run: unconnected, no spend', async () => {
  const s = newStore(10); const p = propose(s, 'u1', 'gemini-3.1-flash-lite-image', { prompt: 'x' }); assert.ok(p.ok); if (!p.ok) return;
  assert.equal(p.job.estimateUsd, 0.0336);
  assert.equal(approve(s, 'u1', p.job.id, p.job.payloadHash, 0.01).ok, false);   // ceiling below estimate
  assert.ok(approve(s, 'u1', p.job.id, p.job.payloadHash, 0.25).ok);
  const d = await dispatch(s, 'u1', p.job.id); assert.ok(d.ok); if (d.ok) { assert.equal(d.job.state, 'FAILED'); assert.match(d.job.error!, /not connected/); assert.equal(d.job.spentUsd, 0); }
  assert.equal(s.reserved.size, 0);
});
test('unpriced provider cannot be approved; planned video is refused at proposal', () => {
  const s = newStore(); const p = propose(s, 'u1', 'openai-gpt-image-1-mini', { prompt: 'x' }); assert.ok(p.ok);
  if (p.ok) assert.equal(approve(s, 'u1', p.job.id, p.job.payloadHash, 5).ok, false);
  assert.equal(propose(s, 'u1', 'real-video', { prompt: 'x', seconds: 5 }).ok, false);
});
test('input limits and cancel', () => {
  const s = newStore();
  for (const bad of [{ prompt: '' }, { prompt: 'x', count: 9 }, { prompt: 'x', width: 9000 }]) assert.equal(propose(s, 'u1', 'mock-image', bad as any).ok, false);
  assert.equal(propose(s, 'u1', 'mock-audio', { prompt: 'x' }).ok, false);
  const p = propose(s, 'u1', 'mock-image', P); if (p.ok) { assert.ok(cancel(s, 'u1', p.job.id).ok); assert.equal(s.jobs.get(p.job.id)!.state, 'CANCELLED'); }
});
test('mock audio is a WAV; mock video is rejected honestly', async () => {
  const s = newStore(); const a = propose(s, 'u1', 'mock-audio', { prompt: 'tone', seconds: 1 }); assert.ok(a.ok); if (!a.ok) return;
  approve(s, 'u1', a.job.id, a.job.payloadHash, 0); const d = await dispatch(s, 'u1', a.job.id); assert.ok(d.ok && d.job.result?.mime === 'audio/wav');
  const v = propose(s, 'u1', 'mock-video', { prompt: 'x', seconds: 2 }); assert.ok(v.ok); if (!v.ok) return;
  approve(s, 'u1', v.job.id, v.job.payloadHash, 0); const r = await dispatch(s, 'u1', v.job.id); assert.ok(r.ok && r.job.state === 'FAILED' && r.job.result === null);
});
test('byte validation rejects a mismatched type', () => {
  assert.ok(validateBytes('image', 'image/png', new Uint8Array([1, 2, 3])));
  assert.ok(CAPABILITIES.every((c) => c.mock || c.availability !== 'AVAILABLE'));
});

import { mediaQuote, mediaRun, mediaCatalog } from '../api/_lib/media-jobs';
test('stateless run needs the exact quoted hash and a ceiling', async () => {
  const q = mediaQuote('mock-image', { prompt: 'x', width: 32, height: 32 }); assert.ok(q.ok); if (!q.ok) return;
  assert.equal((await mediaRun('u', 'mock-image', { prompt: 'x', width: 32, height: 32 }, 'bad', 0)).ok, false);
  assert.equal((await mediaRun('u', 'mock-image', { prompt: 'changed', width: 32, height: 32 }, q.payloadHash, 0)).ok, false);
  const r = await mediaRun('u', 'mock-image', { prompt: 'x', width: 32, height: 32 }, q.payloadHash, 0); assert.ok(r.ok && r.job.state === 'SUCCEEDED' && r.job.mock);
  const g = await mediaRun('u', 'gemini-3.1-flash-lite-image', { prompt: 'x' }, (mediaQuote('gemini-3.1-flash-lite-image', { prompt: 'x' }) as any).payloadHash, 0.25);
  assert.ok(g.ok && g.job.state === 'FAILED' && g.job.spentUsd === 0);
  assert.ok(mediaCatalog().length >= 6);
});
