import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRIVE_MIMES, driveConfigured, driveMockSave, driveStart, redirectUri } from '../api/_lib/drive';

const fakeDb = () => {
  const rows: any[] = [];
  return { rows, collection: (n: string) => ({ insertOne: async (d: any) => { rows.push({ n, ...d }); }, countDocuments: async () => 0, deleteMany: async () => {} }) };
};

test('is not configured without server credentials and refuses to start', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    assert.equal(driveConfigured(), false);
    const r = await driveStart(fakeDb(), 'x.vercel.app');
    assert.equal(r.ok, false);
});
test('mock save keeps no bytes and is audited', async () => {
    const db = fakeDb();
    assert.equal((await driveMockSave(db, 'a.mp4', 'video/mp4', 5_000_000)).ok, true);
    const f = db.rows.find((x) => x.n === 'drive_files');
    assert.equal(f.mock, true);
    assert.equal(f.data, undefined);
    assert.ok(db.rows.some((x) => x.n === 'net_audit' && x.type === 'drive_mock_file'));
});
test('rejects unsupported types and builds a fixed redirect uri', async () => {
    assert.equal((await driveMockSave(fakeDb(), 'x.exe', 'application/x-msdownload', 1)).ok, false);
    assert.equal(DRIVE_MIMES.has('text/html'), false);
    assert.equal(redirectUri('h.app'), 'https://h.app/oauth/drive');
});
import { driveHash, DRIVE_ACTIONS } from '../api/_lib/drive';
test('drive action hash binds id, type and every arg', () => {
  const h = driveHash('dra-1', 'trash', { fileId: 'abcdefghijk' });
  assert.equal(h, driveHash('dra-1', 'trash', { fileId: 'abcdefghijk' }));
  assert.notEqual(h, driveHash('dra-1', 'trash', { fileId: 'abcdefghijl' }));
  assert.notEqual(h, driveHash('dra-2', 'trash', { fileId: 'abcdefghijk' }));
  assert.notEqual(h, driveHash('dra-1', 'move', { fileId: 'abcdefghijk' }));
  assert.equal(DRIVE_ACTIONS.trash.risk, 'high');
  assert.equal(DRIVE_ACTIONS.overwrite_text.risk, 'high');
});
import { uploadMime } from '../api/_lib/drive';
test('uploads accept any file type, with a safe fallback', () => {
  assert.equal(uploadMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(uploadMime('application/zip'), 'application/zip');
  assert.equal(uploadMime(''), 'application/octet-stream');
  assert.equal(uploadMime('bad type\r\nx: y'), null);
});
test('full access is requested only when asked for, and the default stays drive.file', async () => {
  process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'sec'; process.env.JARVIS_MASTER_KEY = 'k'.repeat(40);
  const db = { collection: () => ({ insertOne: async () => {}, deleteMany: async () => {} }) };
  const a: any = await driveStart(db, 'h.app');
  const b: any = await driveStart(db, 'h.app', true);
  assert.equal(new URL(a.url).searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(new URL(b.url).searchParams.get('scope'), 'https://www.googleapis.com/auth/drive');
});
