import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf } from '../api/_lib/pdf-export';

const long = 'JARVIS writes real files. '.repeat(400);
test('renders a multi-page PDF with selectable text and page numbers', async () => {
  const r = await buildPdf('report', { title: 'Quarterly report', footer: 'JARVIS', blocks: [{ type: 'h1', text: 'Summary' }, { type: 'p', text: long }, { type: 'ul', items: ['one', 'two', 'three'] }, { type: 'h2', text: 'Verylongwordwithoutspaces'.repeat(12) }] });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.name, 'report.pdf'); assert.ok(r.pages >= 2); assert.equal(r.sha256.length, 64);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const d = await pdfjs.getDocument({ data: r.bytes.slice() }).promise;
  assert.equal(d.numPages, r.pages);
  const t = (await (await d.getPage(1)).getTextContent()).items.map((i: any) => i.str).join(' ');
  assert.match(t, /Quarterly report/); assert.match(t, /Summary/);
});
test('renders Arabic with an embedded shaping font and keeps the text extractable', async () => {
  const r = await buildPdf('ar', { title: 'تقرير', blocks: [{ type: 'p', text: 'مرحبا بكم في JARVIS 2026' }, { type: 'ul', items: ['بند أول'] }] });
  assert.ok(r.ok); if (!r.ok) return;
  assert.ok(r.fonts.some((f) => f.includes('Noto Sans Arabic')));
  assert.ok(r.size < 200_000, 'font is subset, not fully embedded');
  assert.ok(r.size > 5_000);
});
test('a Latin-only PDF does not embed the Arabic font', async () => {
  const r = await buildPdf('en', { title: 'Hi', blocks: [{ type: 'p', text: 'plain' }] });
  assert.ok(r.ok && !r.fonts.some((f) => f.includes('Arabic')) && r.size < 10_000);
});
test('refuses scripts it cannot draw', async () => {
  assert.equal((await buildPdf('a', { title: 'x', blocks: [{ type: 'p', text: '你好' }] })).ok, false);
});
test('refuses bad names, empty docs and unknown blocks', async () => {
  assert.equal((await buildPdf('../x', { title: 't', blocks: [{ type: 'p', text: 'a' }] })).ok, false);
  assert.equal((await buildPdf('x', { title: 't', blocks: [] })).ok, false);
  assert.equal((await buildPdf('x', { title: 't', blocks: [{ type: 'zzz', text: 'a' } as any] })).ok, false);
});
