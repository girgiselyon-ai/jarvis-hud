// Step 3b (local): DOCX, XLSX and PPTX from structured data with deterministic libraries (docx, exceljs, pptxgenjs; all MIT).
// No provider, no network. Every file is re-opened as a ZIP and its parts are checked before it is returned.
// These are exported files, not live Google Docs/Sheets/Slides. Latin and Arabic text are stored as-is (Office apps shape text themselves).
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import type PptxGenJSType from 'pptxgenjs';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { safeName } from './exporters.js';

export type OfficeKind = 'docx' | 'xlsx' | 'pptx';
const MIME: Record<OfficeKind, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const REQUIRED: Record<OfficeKind, string[]> = {
  docx: ['[Content_Types].xml', 'word/document.xml'],
  xlsx: ['[Content_Types].xml', 'xl/workbook.xml'],
  pptx: ['[Content_Types].xml', 'ppt/presentation.xml'],
};
export interface OfficeOk { ok: true; name: string; mime: string; bytes: Uint8Array; size: number; sha256: string; parts: number }
export interface OfficeErr { ok: false; error: string }
export const MAX_OFFICE_BYTES = 5_000_000;
const err = (error: string): OfficeErr => ({ ok: false, error });
const tidy = (s: unknown) => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

export type DocBlock = { type: 'h1' | 'h2' | 'p'; text: string } | { type: 'ul'; items: string[] };
export interface DocxInput { title: string; blocks: DocBlock[] }
export interface XlsxInput { sheets: { name: string; rows: unknown[][] }[] }
export interface PptxInput { title: string; slides: { title: string; bullets?: string[]; notes?: string }[] }

async function finish(kind: OfficeKind, fname: string, raw: Uint8Array | Buffer): Promise<OfficeOk | OfficeErr> {
  const bytes = new Uint8Array(raw);
  if (bytes.length > MAX_OFFICE_BYTES) return err('File is larger than the size limit.');
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); } catch { return err('Generated file did not open as an Office package.'); }
  const names = Object.keys(zip.files);
  for (const need of REQUIRED[kind]) if (!zip.file(need)) return err(`Generated file is missing ${need}.`);
  if (names.some((n) => n.includes('..') || n.startsWith('/') || /\.(exe|dll|js|vbs|bat|sh|bin)$/i.test(n))) return err('Generated package contains an unsafe part.');
  return { ok: true, name: fname, mime: MIME[kind], bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), parts: names.length };
}
function nameFor(name: string, kind: OfficeKind) { const n = safeName(name, kind as any); return n; }

export async function buildDocx(name: string, d: DocxInput): Promise<OfficeOk | OfficeErr> {
  const fname = nameFor(name, 'docx'); if (!fname) return err('File name is not allowed.');
  if (!d || !d.title || !Array.isArray(d.blocks) || !d.blocks.length || d.blocks.length > 500) return err('A document needs a title and 1 to 500 blocks.');
  const kids: Paragraph[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(tidy(d.title))] })];
  for (const b of d.blocks) {
    if (b.type === 'h1') kids.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(tidy(b.text))] }));
    else if (b.type === 'h2') kids.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(tidy(b.text))] }));
    else if (b.type === 'p') kids.push(new Paragraph({ children: [new TextRun(tidy(b.text))] }));
    else if (b.type === 'ul') for (const it of b.items) kids.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(tidy(it))] }));
    else return err('Unknown block type.');
  }
  return finish('docx', fname, await Packer.toBuffer(new Document({ title: tidy(d.title).slice(0, 120), creator: 'JARVIS', sections: [{ children: kids }] })));
}

/** Text that starts like a formula is stored as plain text, never as a formula. */
export async function buildXlsx(name: string, d: XlsxInput): Promise<OfficeOk | OfficeErr> {
  const fname = nameFor(name, 'xlsx'); if (!fname) return err('File name is not allowed.');
  if (!d || !Array.isArray(d.sheets) || !d.sheets.length || d.sheets.length > 10) return err('A workbook needs 1 to 10 sheets.');
  const wb = new ExcelJS.Workbook(); wb.creator = 'JARVIS';
  const used = new Set<string>();
  for (const s of d.sheets) {
    const sn = tidy(s.name).replace(/[\\/*?:\[\]]/g, ' ').trim().slice(0, 31);
    if (!sn || used.has(sn.toLowerCase())) return err('Sheet names must be unique and not empty.');
    used.add(sn.toLowerCase());
    if (!Array.isArray(s.rows) || !s.rows.length || s.rows.length * Math.max(...s.rows.map((r) => r.length)) > 50_000) return err('Each sheet needs rows within the size limit.');
    const ws = wb.addWorksheet(sn);
    s.rows.forEach((r, ri) => r.forEach((v, ci) => {
      const cell = ws.getCell(ri + 1, ci + 1);
      if (typeof v === 'number' && Number.isFinite(v)) cell.value = v;
      else if (typeof v === 'boolean') cell.value = v;
      else { cell.value = { richText: [{ text: tidy(v) }] } as any; }
    }));
    ws.getRow(1).font = { bold: true };
  }
  return finish('xlsx', fname, (await wb.xlsx.writeBuffer()) as Buffer);
}

/** pptxgenjs ships an ES build that Vercel's Node cannot load ("Cannot use import statement outside a module"), which took the whole
 *  function down at load. Load it lazily through require so Node picks its CommonJS build, and only when a deck is requested. */
function loadPptx(): typeof PptxGenJSType {
  const req = createRequire(process.cwd().replace(/\/?$/, '/') + 'package.json');
  const m = req('pptxgenjs');
  return (m && m.default ? m.default : m) as typeof PptxGenJSType;
}

export async function buildPptx(name: string, d: PptxInput): Promise<OfficeOk | OfficeErr> {
  const fname = nameFor(name, 'pptx'); if (!fname) return err('File name is not allowed.');
  if (!d || !d.title || !Array.isArray(d.slides) || !d.slides.length || d.slides.length > 60) return err('A deck needs a title and 1 to 60 slides.');
  const PptxGenJS = loadPptx(); const p = new PptxGenJS(); p.title = tidy(d.title).slice(0, 120); p.author = 'JARVIS'; p.layout = 'LAYOUT_16x9';
  const cover = p.addSlide(); cover.background = { color: '0B1B24' };
  cover.addText(tidy(d.title), { x: 0.7, y: 2.2, w: 8.6, h: 1.2, fontSize: 36, bold: true, color: '7FE7FF', fontFace: 'Arial' });
  for (const s of d.slides) {
    const sl = p.addSlide(); sl.background = { color: 'FFFFFF' };
    sl.addText(tidy(s.title), { x: 0.6, y: 0.4, w: 8.8, h: 0.9, fontSize: 28, bold: true, color: '0B1B24', fontFace: 'Arial', fit: 'shrink' });
    const bl = (s.bullets ?? []).slice(0, 12).map((b) => ({ text: tidy(b), options: { bullet: true, breakLine: true } }));
    if (bl.length) sl.addText(bl, { x: 0.8, y: 1.5, w: 8.4, h: 3.6, fontSize: 20, color: '222222', fontFace: 'Arial', valign: 'top', fit: 'shrink' });
    if (s.notes) sl.addNotes(tidy(s.notes));
  }
  return finish('pptx', fname, (await p.write({ outputType: 'nodebuffer' })) as Buffer);
}
