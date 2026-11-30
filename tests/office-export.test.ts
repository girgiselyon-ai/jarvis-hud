import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { buildDocx, buildXlsx, buildPptx } from '../api/_lib/office-export';

test('docx reopens and contains the text', async () => {
  const r = await buildDocx('memo', { title: 'Memo', blocks: [{ type: 'h1', text: 'Heading' }, { type: 'p', text: 'Body مرحبا' }, { type: 'ul', items: ['a', 'b'] }] });
  assert.ok(r.ok); if (!r.ok) return;
  const xml = await (await JSZip.loadAsync(r.bytes)).file('word/document.xml')!.async('string');
  assert.match(xml, /Heading/); assert.match(xml, /مرحبا/); assert.equal(r.name, 'memo.docx'); assert.equal(r.sha256.length, 64);
});
test('xlsx keeps numbers as numbers and formula-looking text as text', async () => {
  const r = await buildXlsx('sheet', { sheets: [{ name: 'Data', rows: [['name', 'amount'], ['=HYPERLINK("http://x")', 42], ['+cmd', 1.5]] }] });
  assert.ok(r.ok); if (!r.ok) return;
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(r.bytes));
  const ws = wb.getWorksheet('Data')!;
  assert.equal(ws.getCell(2, 2).value, 42);
  const c = ws.getCell(2, 1).value as any;
  assert.ok(!c.formula && !c.result, 'not a formula');
  const xml = await (await JSZip.loadAsync(r.bytes)).file('xl/worksheets/sheet1.xml')!.async('string');
  assert.doesNotMatch(xml, /<f>/);
});
test('xlsx refuses duplicate sheet names and empty input', async () => {
  assert.equal((await buildXlsx('s', { sheets: [{ name: 'A', rows: [[1]] }, { name: 'a', rows: [[1]] }] })).ok, false);
  assert.equal((await buildXlsx('s', { sheets: [] })).ok, false);
});
test('pptx has the expected slides', async () => {
  const r = await buildPptx('deck', { title: 'Deck', slides: [{ title: 'One', bullets: ['x', 'y'], notes: 'n' }, { title: 'Two' }] });
  assert.ok(r.ok); if (!r.ok) return;
  const z = await JSZip.loadAsync(r.bytes);
  assert.ok(z.file('ppt/slides/slide1.xml') && z.file('ppt/slides/slide3.xml'));
  assert.match(await z.file('ppt/slides/slide2.xml')!.async('string'), /One/);
});
test('office builders refuse bad names and bad blocks', async () => {
  assert.equal((await buildDocx('../x', { title: 't', blocks: [{ type: 'p', text: 'a' }] })).ok, false);
  assert.equal((await buildDocx('x', { title: 't', blocks: [{ type: 'zz', text: 'a' } as any] })).ok, false);
  assert.equal((await buildPptx('x', { title: 't', slides: [] })).ok, false);
});
