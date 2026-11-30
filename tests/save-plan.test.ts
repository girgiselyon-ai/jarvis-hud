import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatedArtifact, planSave, executeSave, mockDrive, mockDevice, savePlanAction, saveRunAction } from '../api/_lib/save-plan.ts';

const A = { ownerId: 'A', workspaceId: 'WA' };
const B = { ownerId: 'B', workspaceId: 'WB' };
const bytes = new TextEncoder().encode('%PDF-1.4 hello');
const drive = { kind: 'drive' as const, connectionId: 'c1', folderId: 'f1' };

test('plan shows destination, final name and no other copy; save is verified by read-back', async () => {
  const j = generatedArtifact(A, 'report.pdf', bytes); const d = mockDrive({ connected: true, folders: ['f1'] });
  const plan = await planSave(A, j, drive, d); assert.ok(!('error' in plan)); if ('error' in plan) return;
  assert.equal(plan.otherCopies, 'none'); assert.equal(plan.finalName, 'report.pdf'); assert.equal(plan.where, 'Drive folder f1');
  const r = await executeSave(A, j, bytes, plan, plan.planHash, d);
  assert.equal(r.state, 'SAVED'); assert.equal(r.job.state, 'saved'); assert.equal(d.files.size, 1);
});
test('approval must match the exact plan; nothing is written otherwise', async () => {
  const j = generatedArtifact(A, 'a.pdf', bytes); const d = mockDrive({ connected: true, folders: ['f1'] });
  const plan = await planSave(A, j, drive, d); if ('error' in plan) throw Error('x');
  assert.equal((await executeSave(A, j, bytes, plan, 'nope', d)).state, 'FAILED');
  assert.equal((await executeSave(A, j, new TextEncoder().encode('changed'), plan, plan.planHash, d)).state, 'FAILED');
  assert.equal(d.files.size, 0);
});
test('no silent overwrite: a taken name is versioned and shown before approval', async () => {
  const d = mockDrive({ connected: true, folders: ['f1'] });
  for (let i = 0; i < 2; i++) { const j = generatedArtifact(A, 'x.pdf', bytes); const p = await planSave(A, j, drive, d); if ('error' in p) throw Error('x'); if (i) { assert.equal(p.finalName, 'x (2).pdf'); assert.equal(p.renamedBecauseTaken, true); } await executeSave(A, j, bytes, p, p.planHash, d); }
  assert.equal(d.files.size, 2);
});
test('Drive off or device offline: honest pending state, no fallback, no second copy', async () => {
  const j = generatedArtifact(A, 'r.pdf', bytes);
  const off = mockDrive({ connected: false, folders: [] }); const pl = await planSave(A, j, drive, off); assert.ok('error' in pl);
  const dev = mockDevice({ online: true, id: 'pc', allowed: ['/Docs'] });
  const drv = mockDrive({ connected: true, folders: ['f1'] });
  const t = { kind: 'device' as const, deviceId: 'pc', directory: '/Docs' };
  const plan = await planSave(A, j, t, dev); if ('error' in plan) throw Error('x');
  const offline = mockDevice({ online: false, id: 'pc', allowed: ['/Docs'] });
  const r = await executeSave(A, j, bytes, plan, plan.planHash, offline);
  assert.equal(r.state, 'SAVE_PENDING'); assert.match(r.message, /NOT saved/); assert.equal(drv.files.size, 0); assert.equal(offline.files.size, 0);
  assert.ok('error' in (await planSave(A, j, { ...t, directory: '/etc' }, dev)));
});
test('read-back mismatch is FAILED, not SAVED; other owner is refused', async () => {
  const j = generatedArtifact(A, 'm.pdf', bytes); const d = mockDrive({ connected: true, folders: ['f1'] });
  const plan = await planSave(A, j, drive, d); if ('error' in plan) throw Error('x');
  const liarFiles = new Map<string, Uint8Array>();
  const liar = { ...d, write: async (_t: any, n: string, b: Uint8Array) => { liarFiles.set(n, new Uint8Array(b)); return { receipt: 'x' }; }, read: async () => new TextEncoder().encode('tampered') } as typeof d;
  assert.equal((await executeSave(A, j, bytes, plan, plan.planHash, liar)).state, 'FAILED');
  assert.equal((await executeSave(B, j, bytes, plan, plan.planHash, d)).state, 'FAILED');
  assert.ok('error' in (await planSave(B, j, drive, d)));
  assert.equal(d.files.size, 0); assert.equal(liarFiles.size, 1);
});
test('bad file names and extensions are refused before anything is planned', () => {
  for (const n of ['../etc/passwd', 'a.exe', 'noext', '.hidden.pdf', 'x/y.pdf', '']) assert.throws(() => generatedArtifact(A, n, bytes));
});
test('route actions: plan then run with the shown hash saves to the mock device only', async () => {
  const b64 = Buffer.from(bytes).toString('base64');
  const target = { kind: 'device', directory: '/Documents/JARVIS' };
  const p = await savePlanAction('owner-1', { name: 'notes.pdf', base64: b64, target });
  assert.equal(p.ok, true); assert.equal(p.mock, true);
  const wrong = await saveRunAction('owner-1', { name: 'notes.pdf', base64: b64, target, approvedHash: 'nope' });
  assert.equal(wrong.state, 'FAILED');
  const r = await saveRunAction('owner-1', { name: 'notes.pdf', base64: b64, target, approvedHash: (p as any).plan.planHash });
  assert.equal(r.state, 'SAVED'); assert.match(String(r.message), /No other copy/);
  const driveTry = await savePlanAction('owner-1', { name: 'notes.pdf', base64: b64, target: { kind: 'drive', folderId: 'f1' } });
  assert.equal(driveTry.ok, false); assert.match(String((driveTry as any).error), /not connected/);
  const outside = await savePlanAction('owner-1', { name: 'notes.pdf', base64: b64, target: { kind: 'device', directory: '/etc' } });
  assert.equal(outside.ok, false);
});
