// Step 3a (local): structured document -> real PDF bytes with a local renderer (pdf-lib, MIT). No provider, no network, no per-file fee.
// Scripts: Latin (built-in Helvetica) and Arabic (embedded Noto Sans Arabic, SIL OFL 1.1, shaped by fontkit, laid out right to left).
// Other scripts are REFUSED instead of drawing broken glyphs. Simple mixed Arabic/Latin lines place each run correctly;
// deeply nested bidirectional text is not guaranteed.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { safeName } from './exporters.js';

export type Block = ({ type: 'h1' | 'h2' | 'p' } & { text: string }) | { type: 'ul'; items: string[] };
export interface PdfDoc { title: string; blocks: Block[]; footer?: string }
export interface PdfOk { ok: true; name: string; mime: 'application/pdf'; bytes: Uint8Array; size: number; sha256: string; pages: number; fonts: string[] }
export interface PdfErr { ok: false; error: string }

export const MAX_PDF_BLOCKS = 400;
export const MAX_PDF_CHARS = 120_000;
const PAGE = { w: 595.28, h: 841.89, m: 56 };
// The font files sit next to the function. import.meta.url does not exist when
// the function is bundled to CommonJS, and resolving it at load killed the whole
// route. Resolve lazily: without fonts an Arabic PDF is an honest error, not a
// dead endpoint.
const fontDir = (): URL | null => {
  try { return new URL('../_assets/fonts/', import.meta.url); } catch { return null; }
};

const AR = '\\u0600-\\u06ff\\u0750-\\u077f\\u08a0-\\u08ff\\ufb50-\\ufdff\\ufe70-\\ufeff';
const AR_RE = new RegExp(`[${AR}]`);
const ARSEG = new RegExp(`([${AR}]+(?:[\\s\\u00a0.,:;!?()\\u00ab\\u00bb\\-\\u2013\\u2014\\u2022\\u060c\\u061b\\u061f]*[${AR}]+)*)`);
const DRAWABLE = new RegExp(`^[\\u0009\\u000a\\u000d\\u0020-\\u007e\\u00a0-\\u00ff\\u2013\\u2014\\u2018\\u2019\\u201c\\u201d\\u2022\\u2026\\u20ac\\u060c\\u061b\\u061f${AR}]*$`);
const clean = (s: string) => s.replace(/\r/g, '').replace(/\t/g, '    ').replace(/[\u200e\u200f]/g, '');

interface Fonts { lat: PDFFont; latB: PDFFont; ar: PDFFont; arB: PDFFont; usedAr: boolean }
interface Run { t: string; font: PDFFont; arabic: boolean }
type Weight = 'r' | 'b';
const pick = (f: Fonts, w: Weight) => ({ lat: w === 'b' ? f.latB : f.lat, ar: w === 'b' ? f.arB : f.ar });

function runs(text: string, f: Fonts, w: Weight): Run[] {
  const p = pick(f, w);
  const out: Run[] = [];
  for (const t of text.split(ARSEG).filter((x) => x !== '')) {
    if (AR_RE.test(t)) { out.push({ t, font: p.ar, arabic: true }); continue; }
    // Edge spaces are their own runs, so a right-to-left line keeps them between the right neighbours.
    const m = /^( *)([\s\S]*?)( *)$/.exec(t)!;
    for (const part of [m[1], m[2], m[3]]) if (part) out.push({ t: part, font: p.lat, arabic: false });
  }
  return out;
}
const widthOf = (text: string, f: Fonts, size: number, w: Weight) => runs(text, f, w).reduce((a, r) => a + r.font.widthOfTextAtSize(r.t, size), 0);
/** A paragraph is right-to-left when its first letter is Arabic. */
const isRtl = (text: string) => { const m = /[A-Za-z\u00c0-\u00ff]|[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/.exec(text); return !!m && AR_RE.test(m[0]); };

function wrap(text: string, f: Fonts, size: number, width: number, w: Weight): string[] {
  const out: string[] = [];
  for (const para of clean(text).split('\n')) {
    let line = '';
    for (const word of para.split(/ +/)) {
      let piece = word;
      while (widthOf(piece, f, size, w) > width) {
        let cut = piece.length - 1;
        while (cut > 1 && widthOf(piece.slice(0, cut), f, size, w) > width) cut--;
        if (line) { out.push(line); line = ''; }
        out.push(piece.slice(0, cut)); piece = piece.slice(cut);
      }
      const test = line ? `${line} ${piece}` : piece;
      if (widthOf(test, f, size, w) <= width) line = test; else { out.push(line); line = piece; }
    }
    out.push(line);
  }
  return out;
}

export async function buildPdf(name: string, doc: PdfDoc): Promise<PdfOk | PdfErr> {
  const fname = safeName(name, 'pdf');
  if (!fname) return { ok: false, error: 'File name is not allowed. Use a short flat name with no slashes or special characters.' };
  if (!doc || typeof doc.title !== 'string' || !Array.isArray(doc.blocks) || !doc.blocks.length) return { ok: false, error: 'A PDF needs a title and at least one block.' };
  if (doc.blocks.length > MAX_PDF_BLOCKS) return { ok: false, error: `Too many blocks (max ${MAX_PDF_BLOCKS}).` };
  const texts = [doc.title, doc.footer ?? '', ...doc.blocks.flatMap((b) => ('items' in b ? (Array.isArray(b.items) ? b.items : [undefined as any]) : [b.text]))];
  if (texts.some((t) => typeof t !== 'string')) return { ok: false, error: 'Blocks must contain text.' };
  if (texts.join('').length > MAX_PDF_CHARS) return { ok: false, error: 'Document is too long.' };
  if (texts.some((t) => !DRAWABLE.test(t))) return { ok: false, error: 'This renderer supports Latin and Arabic text. Other scripts are not supported yet, so no PDF was made.' };

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const needAr = texts.some((t) => AR_RE.test(t));
  const f: Fonts = {
    lat: await pdf.embedFont(StandardFonts.Helvetica), latB: await pdf.embedFont(StandardFonts.HelveticaBold),
    ar: undefined as any, arB: undefined as any, usedAr: needAr,
  };
  if (needAr) {
    const dir = fontDir();
    if (!dir) return { ok: false, error: 'Arabic needs the bundled Noto Sans Arabic fonts and this deployment did not include them, so no PDF was made.' };
    f.ar = await pdf.embedFont(readFileSync(new URL('NotoSansArabic-Regular.ttf', dir)), { subset: true });
    f.arB = await pdf.embedFont(readFileSync(new URL('NotoSansArabic-Bold.ttf', dir)), { subset: true });
  }
  pdf.setTitle(doc.title.slice(0, 120)); pdf.setProducer('JARVIS local renderer'); pdf.setCreator('JARVIS');
  const width = PAGE.w - PAGE.m * 2;
  let page = pdf.addPage([PAGE.w, PAGE.h]);
  let y = PAGE.h - PAGE.m;
  const need = (h: number) => { if (y - h < PAGE.m) { page = pdf.addPage([PAGE.w, PAGE.h]); y = PAGE.h - PAGE.m; } };
  const ink = rgb(0.1, 0.1, 0.12);

  /** Draw one wrapped line. Right-to-left paragraphs align to the right margin and place runs from right to left. */
  const drawLine = (line: string, size: number, w: Weight, rtl: boolean, indent: number) => {
    if (!line) return;
    const rs = runs(line, f, w);
    const total = rs.reduce((a, r) => a + r.font.widthOfTextAtSize(r.t, size), 0);
    if (rtl) {
      let x = PAGE.w - PAGE.m - indent;
      for (const r of rs) { const rw = r.font.widthOfTextAtSize(r.t, size); x -= rw; page.drawText(r.t, { x, y, size, font: r.font, color: ink }); }
    } else {
      let x = PAGE.m + indent;
      for (const r of rs) { page.drawText(r.t, { x, y, size, font: r.font, color: ink }); x += r.font.widthOfTextAtSize(r.t, size); }
    }
    void total;
  };
  const draw = (text: string, size: number, lead: number, w: Weight, indent = 0, bullet = false) => {
    const rtl = isRtl(text);
    const lines = wrap(text, f, size, width - indent, w);
    lines.forEach((l, i) => {
      need(lead); y -= lead; drawLine(l, size, w, rtl, indent);
      if (bullet && i === 0) page.drawText('\u2022', { x: rtl ? PAGE.w - PAGE.m - 8 : PAGE.m + 2, y, size, font: f.lat, color: ink });
    });
  };

  draw(doc.title, 20, 26, 'b');
  y -= 8;
  for (const b of doc.blocks) {
    if (b.type === 'h1') { y -= 8; draw(b.text, 15, 20, 'b'); y -= 2; }
    else if (b.type === 'h2') { y -= 6; draw(b.text, 12.5, 17, 'b'); }
    else if (b.type === 'p') { draw(b.text, 11, 15, 'r'); y -= 6; }
    else if (b.type === 'ul') { for (const it of b.items) draw(it, 11, 15, 'r', 14, true); y -= 4; }
    else return { ok: false, error: 'Unknown block type.' };
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`${(doc.footer && !AR_RE.test(doc.footer) ? doc.footer : '').slice(0, 80)}${doc.footer && !AR_RE.test(doc.footer) ? '  ' : ''}${i + 1} / ${pages.length}`, { x: PAGE.m, y: 28, size: 9, font: f.lat, color: rgb(0.45, 0.45, 0.5) }));
  const bytes = await pdf.save();
  if (new TextDecoder('latin1').decode(bytes.slice(0, 5)) !== '%PDF-') return { ok: false, error: 'Renderer did not produce a PDF.' };
  return { ok: true, name: fname, mime: 'application/pdf', bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), pages: pages.length, fonts: needAr ? ['Helvetica', 'Noto Sans Arabic (OFL 1.1)'] : ['Helvetica'] };
}
