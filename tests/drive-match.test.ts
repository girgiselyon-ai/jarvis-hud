import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listingLines, pickFile, humanSize, type DriveItem } from '../src/lib/driveMatch.ts';

const f = (id: string, name: string, size = 2048): DriveItem => ({ id, name, mime: 'application/pdf', folder: false, size, link: '' });
const d = (id: string, name: string): DriveItem => ({ id, name, mime: 'folder', folder: true, size: 0, link: '' });

test('an empty folder says it is empty instead of looking like a failed listing', () => {
  const r = listingLines('JARVIS', []);
  assert.equal(r.empty, true);
  assert.deepEqual(r.lines, ['DRIVE FOLDER JARVIS: empty']);
  assert.equal(listingLines('', []).lines[0], 'DRIVE FOLDER JARVIS: empty');
});

test('a listing marks folders and files and shows a readable size', () => {
  const r = listingLines('JARVIS', [d('1', 'Reports'), f('2', 'q4.pdf', 2 * 1024 * 1024)]);
  assert.equal(r.empty, false);
  assert.equal(r.lines[0], 'DRIVE FOLDER JARVIS:');
  assert.equal(r.lines[1], '  [folder] Reports');
  assert.equal(r.lines[2], '  [file]   q4.pdf (2.0 MB)');
  assert.equal(humanSize(0), '0 KB');
  assert.equal(humanSize(512), '1 KB');
  assert.equal(humanSize(Number.NaN), '0 KB');
});

test('a missing file is none: it never falls through to a near miss', () => {
  assert.deepEqual(pickFile([f('1', 'q4.pdf')], 'q4-2026.pdf'), { kind: 'none' });
  assert.deepEqual(pickFile([], 'q4.pdf'), { kind: 'none' });
  assert.deepEqual(pickFile([f('1', 'q4.pdf')], '   '), { kind: 'none' });
});

test('two matches refuse and show both, so the user picks and nothing is opened', () => {
  const p = pickFile([f('1', 'q4-report.pdf'), f('2', 'q4-report-final.pdf')], 'q4-report');
  assert.equal(p.kind, 'ambiguous');
  if (p.kind !== 'ambiguous') return;
  assert.equal(p.candidates.length, 2);
  assert.deepEqual(p.candidates.map((c) => c.id), ['1', '2']);
});

test('an exact name wins over a longer partial one', () => {
  const p = pickFile([f('1', 'q4-report-final.pdf'), f('2', 'q4-report.pdf')], 'q4-report.pdf');
  assert.equal(p.kind, 'exact');
  if (p.kind === 'none' || p.kind === 'ambiguous') throw new Error('expected an exact pick');
  assert.equal(p.item.id, '2');
  assert.equal(p.partial, false);
});

test('an exact file id wins even when the name is different', () => {
  const p = pickFile([f('abc123', 'renamed.pdf'), f('other', 'abc123')], 'abc123');
  assert.equal(p.kind, 'id');
  if (p.kind === 'none' || p.kind === 'ambiguous') throw new Error('expected an id pick');
  assert.equal(p.item.id, 'abc123');
});

test('a single partial match is reported as partial, not as an exact hit', () => {
  const p = pickFile([f('1', 'q4-report-old.pdf')], 'q4-report');
  assert.equal(p.kind, 'partial');
  if (p.kind === 'none' || p.kind === 'ambiguous') throw new Error('expected a partial pick');
  assert.equal(p.partial, true);
  assert.equal(p.item.name, 'q4-report-old.pdf');
});

test('folders are never opened as files by name', () => {
  assert.deepEqual(pickFile([d('1', 'q4-report')], 'q4-report'), { kind: 'none' });
});
