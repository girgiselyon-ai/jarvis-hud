import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addAccount, listAccounts, patchAccount, removeAccount, setFeatureAccount, resolveFeatureAccount, canUse, resetProviderAccounts, setMainBrain, mainBrain, setQuotaFromProvider } from '../api/_lib/provider-accounts.ts';

const A = { ownerId: 'user-A' };
const B = { ownerId: 'user-B' };
const input = { provider: 'google', label: 'girgiselyon@gmail.com', plan: 'paid', spendCapUsd: 25, perms: { read: true, write: false, send: false, spend: true } };

test('a new account belongs to its owner only: the other user never sees it', () => {
  resetProviderAccounts();
  const r = addAccount(A, input); assert.equal(r.ok, true); if (!r.ok) return;
  assert.equal(listAccounts(A).length, 1);
  assert.equal(listAccounts(B).length, 0);
  assert.equal(r.account.ownerId, 'user-A');
  assert.equal(r.account.status, 'mock');
  assert.equal(r.account.enabled, false);
});

test('another user cannot change, delete, route to, or use that account', () => {
  resetProviderAccounts();
  const r = addAccount(A, input); if (!r.ok) throw Error('x');
  const id = r.account.id;
  assert.deepEqual(patchAccount(B, id, { label: 'stolen' }), { ok: false, error: 'access denied' });
  assert.deepEqual(removeAccount(B, id), { ok: false, error: 'access denied' });
  assert.deepEqual(setFeatureAccount(B, 'chat', id), { ok: false, error: 'access denied' });
  assert.deepEqual(canUse(B, id, 'read'), { ok: false, error: 'access denied' });
  assert.deepEqual(resolveFeatureAccount(B, 'chat'), { ok: false, error: 'not set' });
  const still = listAccounts(A)[0]; assert.equal(still.label, 'girgiselyon@gmail.com');
});

test('no fallback: a user without an account is blocked, never handed someone else one', () => {
  resetProviderAccounts();
  const a = addAccount(A, input); if (!a.ok) throw Error('x');
  assert.equal(resolveFeatureAccount(A, 'chat').ok, false); // A has not routed anything yet
  assert.equal(setFeatureAccount(A, 'chat', a.account.id).ok, true);
  assert.equal(resolveFeatureAccount(A, 'chat').ok, false); // account exists but is disabled by default
  patchAccount(A, a.account.id, { enabled: true });
  const ok = resolveFeatureAccount(A, 'chat'); assert.equal(ok.ok, true);
  assert.equal(resolveFeatureAccount(B, 'chat').ok, false);
});

test('permissions and spend cap are per account and enforced', () => {
  resetProviderAccounts();
  const r = addAccount(A, input); if (!r.ok) throw Error('x');
  patchAccount(A, r.account.id, { enabled: true });
  assert.equal(canUse(A, r.account.id, 'read').ok, true);
  assert.equal(canUse(A, r.account.id, 'write').ok, false);
  assert.equal(canUse(A, r.account.id, 'spend', 10).ok, true);
  assert.deepEqual(canUse(A, r.account.id, 'spend', 30), { ok: false, error: 'that amount is over the account spend cap' });
  patchAccount(A, r.account.id, { enabled: false });
  assert.deepEqual(canUse(A, r.account.id, 'read'), { ok: false, error: 'that account is disabled' });
});

test('bad input is refused and never half-written', () => {
  resetProviderAccounts();
  assert.equal(addAccount(A, { provider: 'nope', label: 'x' }).ok, false);
  assert.equal(addAccount(A, { provider: 'google', label: '   ' }).ok, false);
  assert.equal(addAccount(A, { provider: 'google', label: 'x', spendCapUsd: 99999 }).ok, false);
  assert.equal(listAccounts(A).length, 0);
  const r = addAccount(A, input); if (!r.ok) throw Error('x');
  assert.equal(patchAccount(A, r.account.id, { spendCapUsd: -1 }).ok, false);
  assert.equal(patchAccount(A, r.account.id, { plan: 'platinum' }).ok, false);
  assert.equal(listAccounts(A)[0].spendCapUsd, 25);
});

test('removing an account also clears the routes that pointed at it', () => {
  resetProviderAccounts();
  const r = addAccount(A, input); if (!r.ok) throw Error('x');
  patchAccount(A, r.account.id, { enabled: true });
  setFeatureAccount(A, 'images', r.account.id);
  assert.equal(resolveFeatureAccount(A, 'images').ok, true);
  removeAccount(A, r.account.id);
  assert.equal(listAccounts(A).length, 0);
  assert.equal(resolveFeatureAccount(A, 'images').ok, false);
});

test('the main brain defaults to the user own Google account and never switches silently', () => {
  resetProviderAccounts();
  assert.equal(mainBrain(A), null);
  const g = addAccount(A, input); if (!g.ok) throw Error('x');
  patchAccount(A, g.account.id, { enabled: true });
  const d = mainBrain(A); assert.equal(d?.source, 'default'); assert.equal(d?.account.id, g.account.id);
  assert.equal(setMainBrain(A, g.account.id).ok, true);
  assert.equal(mainBrain(A)?.source, 'user');
  const o = addAccount(A, { ...input, provider: 'openai', label: 'ChatGPT Plus' }); if (!o.ok) throw Error('x');
  patchAccount(A, o.account.id, { enabled: true });
  assert.equal(setMainBrain(A, o.account.id).ok, true);
  assert.equal(mainBrain(A)?.account.provider, 'openai');
  patchAccount(A, o.account.id, { enabled: false });
  assert.equal(mainBrain(A), null);
  assert.deepEqual(setMainBrain(B, g.account.id), { ok: false, error: 'access denied' });
  assert.equal(mainBrain(B), null);
});

test('quota is read from the provider, never typed, and stays unknown until then', () => {
  resetProviderAccounts();
  const g = addAccount(A, input); if (!g.ok) throw Error('x');
  assert.equal(g.account.quotaTokens, null);
  assert.equal(g.account.quotaReportedAt, null);
  assert.deepEqual(patchAccount(A, g.account.id, { quotaTokens: 500000 }), { ok: false, error: 'quota is read from the provider, not typed' });
  assert.equal(listAccounts(A)[0].quotaTokens, null);
  const r = setQuotaFromProvider(A, g.account.id, 1_000_000, 1_700_000_000_000); assert.equal(r.ok, true);
  assert.equal(listAccounts(A)[0].quotaTokens, 1_000_000);
  assert.equal(listAccounts(A)[0].quotaReportedAt, 1_700_000_000_000);
  assert.deepEqual(setQuotaFromProvider(B, g.account.id, 1), { ok: false, error: 'access denied' });
  assert.equal(setQuotaFromProvider(A, g.account.id, -5).ok, false);
});
