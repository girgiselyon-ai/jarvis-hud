// Step 2: deterministic serializers for text, Markdown, JSON and CSV. No model, no network, no provider cost.
// A model proposes structured data; these functions turn it into bytes and validate them. Nothing here saves or sends.

export type ExportKind = 'txt' | 'md' | 'json' | 'csv' | 'pdf' | 'docx' | 'xlsx' | 'pptx';
export interface ExportOk { ok: true; name: string; mime: string; bytes: Uint8Array; size: number; sha256: string; note?: string }
export interface ExportErr { ok: false; error: string }
const MIME: Record<ExportKind, string> = { txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', json: 'application/json; charset=utf-8', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf', docx: '', xlsx: '', pptx: '' };
export const MAX_EXPORT_BYTES = 2_000_000;
export const MAX_CSV_CELLS = 50_000;

/** Flat, safe file name: no path parts, no control characters, no double extension tricks. */
export function safeName(raw: string, kind: ExportKind): string | null {
  const base = String(raw ?? '').trim().replace(/\.(txt|md|json|csv|pdf)$/i, '');
  if (!base || base.length > 80) return null;
  if (/[\\/\x00-\x1f:*?"<>|]/.test(base) || base.startsWith('.') || base.includes('..')) return null;
  return `${base}.${kind}`;
}

/** A cell that starts with = + - @ tab or CR can run as a formula in a spreadsheet. Prefix it with an apostrophe. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const width = Math.max(...rows.map((r) => (Array.isArray(r) ? r.length : 0)));
  if (!width || rows.length * width > MAX_CSV_CELLS) return null;
  return rows.map((r) => Array.from({ length: width }, (_, i) => csvCell((r as unknown[])[i])).join(',')).join('\r\n') + '\r\n';
}

async function sha256(b: Uint8Array): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(b).digest('hex');
}

export async function buildExport(kind: ExportKind, name: string, content: unknown): Promise<ExportOk | ExportErr> {
  const fname = safeName(name, kind);
  if (!fname) return { ok: false, error: 'File name is not allowed. Use a short flat name with no slashes or special characters.' };
  let text: string;
  let note: string | undefined;
  if (kind === 'json') {
    try { text = JSON.stringify(typeof content === 'string' ? JSON.parse(content) : content, null, 2); } catch { return { ok: false, error: 'Content is not valid JSON.' }; }
    if (text === undefined) return { ok: false, error: 'Content is not valid JSON.' };
  } else if (kind === 'csv') {
    const csv = toCsv(content as unknown[][]);
    if (csv === null) return { ok: false, error: 'CSV needs a non-empty table of rows within the size limit.' };
    text = csv; note = 'Cells that could run as spreadsheet formulas were prefixed with an apostrophe.';
  } else {
    if (typeof content !== 'string' || !content.trim()) return { ok: false, error: 'Text content is empty.' };
    text = content.replace(/\x00/g, '');
  }
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_EXPORT_BYTES) return { ok: false, error: `Content is larger than ${MAX_EXPORT_BYTES} bytes.` };
  // Validate what we are about to hand over: it must decode back to the same text.
  if (new TextDecoder('utf-8', { fatal: true }).decode(bytes) !== text) return { ok: false, error: 'Encoding check failed.' };
  return { ok: true, name: fname, mime: MIME[kind], bytes, size: bytes.length, sha256: await sha256(bytes), note };
}
