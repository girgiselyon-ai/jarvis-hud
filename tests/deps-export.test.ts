import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';

// Guards the dependency overrides (uuid, image-size): exports that embed an image must still build and re-open.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
test('xlsx with an image writes and re-opens', async () => {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('a'); ws.addRow([1, 2]);
  ws.addImage(wb.addImage({ base64: 'data:image/png;base64,' + PNG, extension: 'png' }), 'A3:B4');
  const buf = await wb.xlsx.writeBuffer(); const back = new ExcelJS.Workbook(); await back.xlsx.load(buf as any);
  assert.equal(back.worksheets.length, 1);
});
test('pptx with an image writes a zip', async () => {
  const p = new PptxGenJS(); const s = p.addSlide(); s.addText('hi', { x: 1, y: 1 }); s.addImage({ data: 'image/png;base64,' + PNG, x: 1, y: 2, w: 1, h: 1 });
  const out = (await p.write({ outputType: 'nodebuffer' } as any)) as Buffer;
  assert.equal(out.slice(0, 2).toString(), 'PK');
});

test('pptxgenjs is loaded lazily (a static import crashed the whole function on Vercel) and a deck still builds', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync('api/_lib/office-export.ts', 'utf8');
  assert.doesNotMatch(src, /^import\s+(?!type)[^;]*from 'pptxgenjs'/m);
  const { buildPptx } = await import('../api/_lib/office-export.ts');
  const r: any = await buildPptx('t', { title: 'T', slides: [{ title: 'a', bullets: ['b'] }] } as any);
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200));
});
