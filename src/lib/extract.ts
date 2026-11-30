/** Turn a PDF, EPUB or image into text in the browser, so big files never pass through the 4.5 MB / 60 s server limits.
 *  PDF text layers and EPUB are read locally. Pages without text (scans) and images need the vision brain, only after SHOW. */
export const MAX_FILE_BYTES = 60 * 1024 * 1024;
export const MIN_TEXT_PER_PAGE = 40;

type Pdf = { numPages: number; getPage: (n: number) => Promise<any>; destroy: () => Promise<void> };

async function openPdf(buf: ArrayBuffer): Promise<Pdf> {
  const lib: any = await import('pdfjs-dist');
  const worker: any = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib.getDocument({ data: new Uint8Array(buf) }).promise;
}

export interface PdfRead { pages: string[]; scanned: number[]; total: number; pdf: Pdf }
export async function readPdf(file: File, onPage?: (n: number, total: number) => void): Promise<PdfRead> {
  const pdf = await openPdf(await file.arrayBuffer());
  const pages: string[] = [];
  const scanned: number[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pg = await pdf.getPage(n);
    const tc = await pg.getTextContent();
    let t = '';
    for (const it of tc.items as any[]) { t += it.str + (it.hasEOL ? '\n' : ' '); }
    t = t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    pages.push(t);
    if (t.length < MIN_TEXT_PER_PAGE) scanned.push(n);
    onPage?.(n, pdf.numPages);
  }
  return { pages, scanned, total: pdf.numPages, pdf };
}

/** Render one PDF page to a JPEG (base64, no prefix) no larger than ~1600 px. */
export async function renderPage(pdf: Pdf, n: number): Promise<string> {
  const pg = await pdf.getPage(n);
  const v0 = pg.getViewport({ scale: 1 });
  const sc = Math.min(2, 1600 / Math.max(v0.width, v0.height));
  const vp = pg.getViewport({ scale: sc });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  await pg.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise;
  return c.toDataURL('image/jpeg', 0.8).split(',')[1];
}

export async function imageToJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * sc)); c.height = Math.max(1, Math.round(bmp.height * sc));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82).split(',')[1];
}

/** EPUB: a zip of XHTML chapters. Read them in spine order and keep paragraph breaks. */
export async function readEpub(file: File): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parse = (s: string, t: DOMParserSupportedType) => new DOMParser().parseFromString(s, t);
  const container = await zip.file('META-INF/container.xml')?.async('string');
  const optPath = container ? parse(container, 'application/xml').querySelector('rootfile')?.getAttribute('full-path') : null;
  if (!optPath) throw new Error('not a valid EPUB');
  const opf = parse(await zip.file(optPath)!.async('string'), 'application/xml');
  const base = optPath.includes('/') ? optPath.slice(0, optPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map<string, string>();
  opf.querySelectorAll('manifest > item').forEach((i) => manifest.set(i.getAttribute('id') ?? '', i.getAttribute('href') ?? ''));
  const out: string[] = [];
  for (const ref of Array.from(opf.querySelectorAll('spine > itemref'))) {
    const href = manifest.get(ref.getAttribute('idref') ?? '');
    const f = href ? zip.file(decodeURIComponent(base + href)) : null;
    if (!f) continue;
    const doc = parse(await f.async('string'), 'text/html');
    doc.querySelectorAll('script,style').forEach((x) => x.remove());
    const blocks = Array.from(doc.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre,div')).filter((e) => !e.querySelector('p,li,div,h1,h2,h3,h4,blockquote,pre'));
    const t = (blocks.length ? blocks.map((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim()) : [(doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim()]).filter(Boolean).join('\n\n');
    if (t) out.push(t);
  }
  return out.join('\n\n');
}
