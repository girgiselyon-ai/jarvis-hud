import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runShow, openFile, type Deps, type FilePayload, type It, type Listing, type ViewerItem } from '../src/lib/driveOpen';

/** A fake Drive + viewer + log, so every honest-failure path is exercised without a browser. */
function harness(opts: {
  listings?: Record<string, Listing>;
  files?: Record<string, FilePayload>;
  mounts?: boolean;
} = {}) {
  const logs: string[] = [];
  const opened: ViewerItem[] = [];
  const asked: string[] = [];
  const listings = opts.listings ?? { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [] } };
  const deps: Deps = {
    ls: async (id) => {
      const key = id ?? '1';
      asked.push(key);
      return listings[key] ?? { ok: false, error: 'Drive unavailable' };
    },
    openFile: async (id) => {
      const f = (opts.files ?? {})[id];
      return f ?? { ok: false, error: 'not authorized for this user' };
    },
    openViewer: async (item) => { opened.push(item); return opts.mounts ?? true; },
    log: (line) => { logs.push(line); },
  };
  return { deps, logs, opened, asked };
}

const file = (id: string, name: string): It => ({ id, name, mime: 'text/plain', folder: false, size: 10, link: '' });

test('Drive disconnected: the show fails and nothing is opened', async () => {
  const h = harness({ listings: { '1': { ok: false, error: 'Drive is not connected' } } });
  const r = await runShow('notes.txt', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /not connected/i);
  assert.equal(h.opened.length, 0);
  assert.ok(h.logs.some((l) => l.includes('DRIVE: DRIVE IS NOT CONNECTED')));
});

test('a refused file never reaches the viewer', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f1', 'report.pdf')] } },
    files: { f1: { ok: false, error: 'not authorized for this user' } },
  });
  const r = await runShow('report.pdf', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /not authorized/);
  assert.equal(h.opened.length, 0);
});

test("another user's artifact is reported as refused, not opened", async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('other1', 'their-sheet.csv')] } },
  });
  const r = await runShow('their-sheet.csv', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /not authorized/);
  assert.equal(h.opened.length, 0);
});

test('a network timeout fails honestly instead of claiming an open', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f1', 'notes.txt')] } },
    files: { f1: { ok: false, error: 'Drive link unavailable' } },
  });
  const r = await runShow('notes.txt', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /unavailable/);
  assert.equal(h.opened.length, 0);
});

test('a viewer that does not confirm is a failure, not a success', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f1', 'notes.txt')] } },
    files: { f1: { ok: true, kind: 'text', name: 'notes.txt', mime: 'text/plain', data: 'hi' } },
    mounts: false,
  });
  const r = await runShow('notes.txt', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /did not confirm/i);
  assert.ok(h.logs.some((l) => l.startsWith('VIEWER NOT CONFIRMED')));
});

test('a folder listing that the viewer does not confirm is a failure', async () => {
  const h = harness({ mounts: false });
  const r = await runShow('', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /not confirmed/i);
});

test('an ambiguous name opens nothing and lists the candidates', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('a', 'plan.txt'), file('b', 'plan.txt')] } },
  });
  const r = await runShow('plan.txt', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /More than one file matches/);
  assert.equal(h.opened.length, 0);
  assert.ok(h.logs.some((l) => l.includes('MULTIPLE FILES MATCH')));
});

test('a missing file opens nothing', async () => {
  const h = harness();
  const r = await runShow('nope.txt', h.deps);
  assert.equal(r.status, 'failed');
  assert.match(r.detail, /no such file/);
  assert.equal(h.opened.length, 0);
});

test('a single partial match opens, and says the name was not exact', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f9', 'quarterly-plan.txt')] } },
    files: { f9: { ok: true, kind: 'text', name: 'quarterly-plan.txt', mime: 'text/plain', data: 'x' } },
  });
  const r = await runShow('plan', h.deps);
  assert.equal(r.status, 'executed');
  assert.ok(h.logs.some((l) => l.startsWith('NAME WAS NOT EXACT')));
  assert.equal(h.opened[0]?.fileId, 'f9');
});

test('the same request twice opens twice, with no stale success carried over', async () => {
  const h = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f1', 'notes.txt')] } },
    files: { f1: { ok: true, kind: 'text', name: 'notes.txt', mime: 'text/plain', data: 'hi' } },
  });
  const first = await runShow('notes.txt', h.deps);
  const second = await runShow('notes.txt', h.deps);
  assert.equal(first.status, 'executed');
  assert.equal(second.status, 'executed');
  assert.equal(h.opened.length, 2);
});

test('a successful open reports the file the viewer actually received', async () => {
  const h = harness({
    files: { f1: { ok: true, kind: 'pdf', name: 'report.pdf', mime: 'application/pdf', data: 'JVBERi0=' } },
  });
  const r = await openFile(file('f1', 'report.pdf'), h.deps);
  assert.equal(r.status, 'executed');
  assert.match(r.detail, /report\.pdf/);
  assert.equal(h.opened[0]?.kind, 'pdf');
  assert.equal(h.opened[0]?.fileId, 'f1');
});

test('every show ends with one receipt line carrying its own id and state', async () => {
  const ok = harness({
    listings: { '1': { ok: true, folder: { id: '1', name: 'JARVIS' }, items: [file('f1', 'notes.txt')] } },
    files: { f1: { ok: true, kind: 'text', name: 'notes.txt', mime: 'text/plain', data: 'hi' } },
  });
  await runShow('notes.txt', ok.deps);
  const line = ok.logs.filter((l) => l.startsWith('EXEC: '));
  assert.equal(line.length, 1);
  assert.match(line[0], /^EXEC: OPEN FILE · SUCCEEDED · EXEC-[a-z0-9]+-[a-z0-9]+/);

  const bad = harness({ listings: { '1': { ok: false, error: 'Drive is not connected' } } });
  await runShow('notes.txt', bad.deps);
  const failLine = bad.logs.filter((l) => l.startsWith('EXEC: '));
  assert.equal(failLine.length, 1);
  assert.match(failLine[0], /· FAILED ·/);
});

test('opening a folder lists it with a trail and an honest empty state', async () => {
  const h = harness({ listings: { root: { ok: true, folder: { id: 'root', name: 'JARVIS' }, items: [] } } });
  const { runOpenFolder } = await import('../src/lib/driveOpen');
  const r = await runOpenFolder('root', 'JARVIS', h.deps);
  assert.equal(r.status, 'executed');
  assert.match(r.detail, /0 items/);
  assert.deepEqual(h.opened[0]?.path, ['JARVIS']);
  assert.equal(h.opened[0]?.kind, 'folder');
  assert.ok(h.logs.some((l) => l.startsWith('EXEC: OPEN FOLDER · SUCCEEDED')));
});

test('a nested folder carries the whole trail, and a failure opens nothing', async () => {
  const { runOpenFolder } = await import('../src/lib/driveOpen');
  const ok = harness({ listings: { sub: { ok: true, folder: { id: 'sub', name: 'Notes' }, items: [file('f1', 'a.txt')] } } });
  await runOpenFolder('sub', 'Notes', ok.deps, ['JARVIS']);
  assert.deepEqual(ok.opened[0]?.path, ['JARVIS', 'Notes']);

  const bad = harness({ listings: {} });
  const r = await runOpenFolder('gone', 'Gone', bad.deps);
  assert.equal(r.status, 'failed');
  assert.equal(bad.opened.length, 0);
});
