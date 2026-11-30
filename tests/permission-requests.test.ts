import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestPermission, approveInApp, approveByVoice, denyRequest, listRequests, resetPermissionRequests } from '../api/_lib/permission-requests.ts';

const A = { ownerId: 'user-A' };
const B = { ownerId: 'user-B' };
const ask = { accountId: 'acc-1', accountLabel: 'girgiselyon@gmail.com', provider: 'google', permission: 'write' as const, feature: 'files', reason: 'to create a Google Doc you asked for' };
const fresh = () => { resetPermissionRequests(); const r = requestPermission(A, ask); if (!r.ok) throw Error('x'); return r.request; };

test('a request spells out the exact plan and gives a short code to say out loud', () => {
  const r = fresh();
  assert.equal(r.state, 'pending');
  assert.match(r.planText, /WRITE on google account "girgiselyon@gmail.com" for files/);
  assert.equal(r.code, r.planHash.slice(0, 6).toUpperCase());
  assert.equal(r.approvedVia, null);
  assert.equal(listRequests(A).length, 1);
  assert.equal(listRequests(B).length, 0);
});

test('in-app approval must name the exact plan hash', () => {
  const r = fresh();
  assert.deepEqual(approveInApp(A, r.id, 'deadbeef'), { ok: false, error: 'that approval does not match this exact plan' });
  const ok = approveInApp(A, r.id, r.planHash); assert.equal(ok.ok, true); if (!ok.ok) return;
  assert.equal(ok.request.state, 'approved');
  assert.equal(ok.request.approvedVia, 'app');
  assert.match(ok.shownBack, /Approved in the app:/);
});

test('a spoken yes counts once, only for this plan, and is shown back as text', () => {
  const r = fresh();
  assert.deepEqual(approveByVoice(A, r.id, 'yes go ahead'), { ok: false, error: 'the spoken approval did not name this plan code, so nothing was approved' });
  const ok = approveByVoice(A, r.id, `approve plan ${r.code.toLowerCase()}`);
  assert.equal(ok.ok, true); if (!ok.ok) return;
  assert.equal(ok.request.approvedVia, 'voice');
  assert.match(ok.shownBack, new RegExp(`plan ${r.code}`));
  assert.match(ok.shownBack, /counted once/);
  assert.equal(approveByVoice(A, r.id, `approve plan ${r.code}`).ok, false);
  assert.equal(approveInApp(A, r.id, r.planHash).ok, false);
});

test('a stale request expires and cannot be approved afterwards', () => {
  resetPermissionRequests();
  const t0 = 1_000_000;
  const r = requestPermission(A, ask, t0); if (!r.ok) throw Error('x');
  assert.equal(approveByVoice(A, r.request.id, `approve ${r.request.code}`, t0 + 11 * 60 * 1000).ok, false);
  assert.equal(listRequests(A)[0].state, 'expired');
});

test('another user cannot approve or deny it, and a denied request stays denied', () => {
  const r = fresh();
  assert.deepEqual(approveByVoice(B, r.id, `approve ${r.code}`), { ok: false, error: 'access denied' });
  assert.deepEqual(denyRequest(B, r.id), { ok: false, error: 'access denied' });
  assert.equal(denyRequest(A, r.id).ok, true);
  assert.equal(approveInApp(A, r.id, r.planHash).ok, false);
});

test('a request without a reason or account is refused', () => {
  resetPermissionRequests();
  assert.equal(requestPermission(A, { ...ask, reason: '  ' }).ok, false);
  assert.equal(requestPermission(A, { ...ask, accountId: '' }).ok, false);
  assert.equal(requestPermission(A, { ...ask, permission: 'root' }).ok, false);
  assert.equal(listRequests(A).length, 0);
});
