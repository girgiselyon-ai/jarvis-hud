// File Studio entry point: one request in, one validated file out (as base64). Nothing is saved or sent here; the caller decides what to do with the bytes.
import { buildExport, type ExportKind } from './exporters.js';
import { buildPdf, type Block } from './pdf-export.js';
import { buildDocx, buildXlsx, buildPptx } from './office-export.js';

export const STUDIO_KINDS = ['txt', 'md', 'json', 'csv', 'pdf', 'docx', 'xlsx', 'pptx'] as const;
export type StudioKind = (typeof STUDIO_KINDS)[number];

/** Simple outline text: "# Title" lines become headings, "- x" lines bullets, blank-line separated paragraphs. */
export function parseOutline(src: string): { title: string; blocks: Block[] } {
  const lines = String(src ?? '').replace(/\r/g, '').split('\n');
  let title = ''; const blocks: Block[] = []; let para: string[] = []; let ul: string[] = [];
  const flushP = () => { if (para.length) blocks.push({ type: 'p', text: para.join(' ') }); para = []; };
  const flushU = () => { if (ul.length) blocks.push({ type: 'ul', items: ul }); ul = []; };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (/^#\s+/.test(l) && !title && !blocks.length && !para.length) { title = l.replace(/^#\s+/, ''); continue; }
    if (/^##\s+/.test(l)) { flushP(); flushU(); blocks.push({ type: 'h2', text: l.replace(/^##\s+/, '') }); continue; }
    if (/^#\s+/.test(l)) { flushP(); flushU(); blocks.push({ type: 'h1', text: l.replace(/^#\s+/, '') }); continue; }
    if (/^[-*]\s+/.test(l)) { flushP(); ul.push(l.replace(/^[-*]\s+/, '')); continue; }
    if (!l.trim()) { flushP(); flushU(); continue; }
    flushU(); para.push(l.trim());
  }
  flushP(); flushU();
  return { title: title || 'Untitled', blocks };
}
/** Comma or tab separated lines with quote support. */
export function parseTable(src: string): string[][] {
  const rows: string[][] = [];
  for (const line of String(src ?? '').replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue;
    const sep = line.includes('\t') ? '\t' : ',';
    const cells: string[] = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === sep) { cells.push(cur); cur = ''; } else cur += c;
    }
    cells.push(cur); rows.push(cells);
  }
  return rows;
}
/** Slides: "# Deck title", then "## Slide title" followed by "- bullet" lines. */
export function parseSlides(src: string): { title: string; slides: { title: string; bullets: string[] }[] } {
  const o = parseOutline(src); const slides: { title: string; bullets: string[] }[] = [];
  for (const b of o.blocks) {
    if (b.type === 'h1' || b.type === 'h2') slides.push({ title: b.text, bullets: [] });
    else { if (!slides.length) slides.push({ title: o.title, bullets: [] }); const s = slides[slides.length - 1]; s.bullets.push(...(b.type === 'ul' ? b.items : [b.text])); }
  }
  return { title: o.title, slides: slides.length ? slides : [{ title: o.title, bullets: [] }] };
}

export interface StudioResult { ok: true; name: string; mime: string; size: number; sha256: string; pages?: number; note?: string; base64: string; state: 'GENERATED_NOT_SAVED' }
export async function studioBuild(b: { kind?: unknown; name?: unknown; content?: unknown }): Promise<StudioResult | { ok: false; error: string }> {
  const kind = String(b.kind ?? '') as StudioKind;
  if (!STUDIO_KINDS.includes(kind)) return { ok: false, error: 'Unsupported file type.' };
  const name = String(b.name ?? ''); const content = String(b.content ?? '');
  if (content.length > 200_000) return { ok: false, error: 'Input is too long for the Studio (max 200,000 characters).' };
  let r: any;
  if (kind === 'txt' || kind === 'md' || kind === 'json') r = await buildExport(kind as ExportKind, name, content);
  else if (kind === 'csv') r = await buildExport('csv', name, parseTable(content));
  else if (kind === 'pdf') { const o = parseOutline(content); r = await buildPdf(name, { title: o.title, blocks: o.blocks.length ? o.blocks : [{ type: 'p', text: o.title }] }); }
  else if (kind === 'docx') { const o = parseOutline(content); r = await buildDocx(name, { title: o.title, blocks: o.blocks.length ? o.blocks : [{ type: 'p', text: o.title }] }); }
  else if (kind === 'xlsx') r = await buildXlsx(name, { sheets: [{ name: 'Sheet1', rows: parseTable(content) }] });
  else r = await buildPptx(name, parseSlides(content));
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, name: r.name, mime: r.mime, size: r.size, sha256: r.sha256, pages: r.pages, note: r.note, base64: Buffer.from(r.bytes).toString('base64'), state: 'GENERATED_NOT_SAVED' };
}
