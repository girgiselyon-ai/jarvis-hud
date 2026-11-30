// Step 3a (local): structured document -> real PDF bytes with a local renderer (pdf-lib, MIT). No provider, no network, no per-file fee.
// Limits, stated honestly: Latin text with the built-in Helvetica fonts only. Arabic/RTL and other scripts need an embedded font and
// text shaping, which this renderer does not have, so such content is REFUSED instead of drawing broken glyphs.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { createHash } from 'node:crypto';
import { safeName } from './exporters';

export type Block = { type: 'h1' | 'h2' | 'p' } & { text: string } | { type: 'ul'; items: string[] };
export interface PdfDoc { title: string; blocks: Block[]; footer?: string }
export interface PdfOk { ok: true; name: string; mime: 'application/pdf'; bytes: Uint8Array; size: number; sha256: string; pages: number }
export interface PdfErr { ok: false; error: string }

export const MAX_PDF_BLOCKS = 400;
export const MAX_PDF_CHARS = 120_000;
const PAGE = { w: 595.28, h: 841.89, m: 56 };

/** WinAnsi-safe check: the standard fonts can draw these characters. */
const drawable = (s: string) => /^[\u0009\u000a\u000d\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]*$/.test(s);
const clean = (s: string) => s.replace(/\r/g, '').replace(/\t/g, '    ');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const word of para.split(/ +/)) {
      let w = word;
      // break a single over-long word
      while (font.widthOfTextAtSize(w, size) > width) {
        let cut = w.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(w.slice(0, cut), size) > width) cut--;
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, cut)); w = w.slice(cut);
      }
      const test = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= width) line = test; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

export async function buildPdf(name: string, doc: PdfDoc): Promise<PdfOk | PdfErr> {
  const fname = safeName(name, 'pdf' as any);
  if (!fname) return { ok: false, error: 'File name is not allowed. Use a short flat name with no slashes or special characters.' };
  if (!doc || typeof doc.title !== 'string' || !Array.isArray(doc.blocks) || !doc.blocks.length) return { ok: false, error: 'A PDF needs a title and at least one block.' };
  if (doc.blocks.length > MAX_PDF_BLOCKS) return { ok: false, error: `Too many blocks (max ${MAX_PDF_BLOCKS}).` };
  const texts = [doc.title, doc.footer ?? '', ...doc.blocks.flatMap((b) => ('items' in b ? b.items : [b.text]))];
  if (texts.some((t) => typeof t !== 'string')) return { ok: false, error: 'Blocks must contain text.' };
  if (texts.join('').length > MAX_PDF_CHARS) return { ok: false, error: 'Document is too long.' };
  if (texts.some((t) => !drawable(t))) return { ok: false, error: 'This renderer only supports Latin text. Arabic/RTL or other scripts are not supported yet, so no PDF was made.' };

  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(doc.title.slice(0, 120)); pdf.setProducer('JARVIS local renderer'); pdf.setCreator('JARVIS');
  const width = PAGE.w - PAGE.m * 2;
  let page = pdf.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - PAGE.m;
  const need = (h: number) => { if (y - h < PAGE.m) { page = pdf.addPage([PAGE.w, PAGE.h]); y = PAGE.h - PAGE.m; } };
  const draw = (lines: string[], font: PDFFont, size: number, lead: number, indent = 0, color = rgb(0.1, 0.1, 0.12)) => {
    for (const l of lines) { need(lead); y -= lead; if (l) page.drawText(l, { x: PAGE.m + indent, y, size, font, color }); }
  };
  draw(wrap(doc.title, bold, 20, width), bold, 20, 26);
  y -= 8;
  for (const b of doc.blocks) {
    if (b.type === 'h1') { y -= 8; draw(wrap(b.text, bold, 15, width), bold, 15, 20); y -= 2; }
    else if (b.type === 'h2') { y -= 6; draw(wrap(b.text, bold, 12.5, width), bold, 12.5, 17); }
    else if (b.type === 'p') { draw(wrap(b.text, reg, 11, width), reg, 11, 15); y -= 6; }
    else if (b.type === 'ul') { for (const it of b.items) { const ls = wrap(it, reg, 11, width - 14); need(15); const top = y; draw(ls, reg, 11, 15, 14); page.drawText('\u2022', { x: PAGE.m + 2, y: top - 15, size: 11, font: reg }); } y -= 4; }
    else return { ok: false, error: 'Unknown block type.' };
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`${(doc.footer ?? '').slice(0, 80)}${doc.footer ? '  ' : ''}${i + 1} / ${pages.length}`, { x: PAGE.m, y: 28, size: 9, font: reg, color: rgb(0.45, 0.45, 0.5) }));
  const bytes = await pdf.save();
  if (new TextDecoder('latin1').decode(bytes.slice(0, 5)) !== '%PDF-') return { ok: false, error: 'Renderer did not produce a PDF.' };
  return { ok: true, name: fname.replace(/\.pdf$/, '') + '.pdf', mime: 'application/pdf', bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), pages: pages.length };
}
