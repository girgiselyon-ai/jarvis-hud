import crypto from 'node:crypto';
import { dlp } from './gateway.js';
import { driveCreateText, driveEnsureFolder, driveReadText } from './drive.js';
import { SECTIONS as GUIDE_SECTIONS } from '../../src/lib/guide.js';

type Doc = Record<string, any>;

/** Core knowledge: the FULL text of anything Elyon asks JARVIS to read (a book, notes, an article).
 *  The full text lives in Drive JARVIS/knowledge/<name>/part-NNN.txt. Mongo keeps only a search index (term hashes, no text).
 *  The brain never gets the whole text: knowledge_search returns the best 2 chunks, DLP'd, capped, as untrusted data. */
export const MAX_DOCS = 10;
export const MAX_DOC_CHARS = 2_000_000;
export const MAX_PART = 30_000;
export const MAX_CHUNKS = 3000;
export const CHUNK = 2500;
export const RETURN_CHARS = 2500;
const STOP = new Set('the and for are but not you all any can had her was one our out has have this that with from they will would there their what about which when your were been into than then them these some could other more also its only over such just like very how who why where does did too off per via'.split(' '));

export const tokens = (t: string): string[] => {
  const out: string[] = [];
  for (let w of t.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) {
    if (w.startsWith('ال') && w.length > 4) w = w.slice(2);
    if (/^[a-z]+$/.test(w) && w.length > 4 && w.endsWith('s')) w = w.slice(0, -1);
    if (!STOP.has(w)) out.push(w);
  }
  return out;
};
const h = (w: string): string => crypto.createHash('md5').update(w).digest('base64url').slice(0, 5);
const slugOf = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'doc';
const clean = (v: unknown, n: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Split a part into chunks of about CHUNK chars at paragraph or sentence edges. Offsets refer to the part text. */
export function chunkText(text: string): Array<{ off: number; len: number }> {
  const out: Array<{ off: number; len: number }> = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + CHUNK);
    if (end < text.length) {
      const win = text.slice(i + CHUNK * 0.6, end);
      const k = Math.max(win.lastIndexOf('\n\n'), win.lastIndexOf('\n'), win.lastIndexOf('. '), win.lastIndexOf('۔'), win.lastIndexOf('؟ '));
      if (k > 0) end = i + Math.floor(CHUNK * 0.6) + k + 1;
    }
    out.push({ off: i, len: end - i });
    i = end;
  }
  return out;
}

const view = (d: Doc): Doc => ({ id: d._id, title: d.title, section: d.section, summary: d.summary, notes: d.notes, chars: d.chars, partsDone: d.parts.length, partsTotal: d.partsTotal, status: d.status, chunks: d.chunks, createdAt: d.createdAt, folderId: d.folderId });

export async function knowList(db: any): Promise<Doc> {
  const docs: Doc[] = await db.collection('know_docs').find({}).toArray();
  return { docs: docs.map(view), limits: { docs: MAX_DOCS, docChars: MAX_DOC_CHARS, part: MAX_PART } };
}

/** One part of a document (the browser sends the text in parts so each call stays well under the 60 s and 4.5 MB limits). */
export async function knowPart(db: any, b: Doc): Promise<Doc> {
  const text = String(b.text ?? '');
  const n = Math.floor(Number(b.index));
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: 'bad part number' };
  if (text.length < 1 || text.length > MAX_PART) return { ok: false, error: `a part is 1 to ${MAX_PART} characters` };
  let doc: Doc | null = b.docId ? await db.collection('know_docs').findOne({ _id: String(b.docId) }) : null;
  if (!doc) {
    if (n !== 0) return { ok: false, error: 'document not found, start again from part 0' };
    const title = clean(b.title, 80);
    if (title.length < 2) return { ok: false, error: 'give the document a title' };
    const total = Math.floor(Number(b.totalChars));
    const partsTotal = Math.floor(Number(b.partsTotal));
    if (!(total > 0) || total > MAX_DOC_CHARS) return { ok: false, error: `max ${MAX_DOC_CHARS.toLocaleString('en')} characters per document` };
    if (!(partsTotal > 0)) return { ok: false, error: 'partsTotal missing' };
    if ((await db.collection('know_docs').countDocuments({})) >= MAX_DOCS) return { ok: false, error: `knowledge is full (${MAX_DOCS} documents). Delete one first.` };
    const id = 'kn-' + crypto.randomBytes(5).toString('hex');
    const f = await driveEnsureFolder(db, `knowledge/${slugOf(title)}-${id.slice(3, 7)}`);
    if (!f.ok) return f;
    doc = { _id: id, title, section: clean(b.section, 30) || 'Books', summary: '', notes: '', chars: total, partsTotal, parts: [], chunks: 0, status: 'uploading', folderId: f.id, createdAt: new Date().toISOString() };
    await db.collection('know_docs').insertOne(doc);
  }
  if (doc.parts.some((p: Doc) => p.n === n)) return { ok: true, docId: doc._id, skipped: true, doc: view(doc) };
  if (n !== doc.parts.length) return { ok: false, error: `expected part ${doc.parts.length}`, docId: doc._id };
  const ch = chunkText(text);
  if (((await db.collection('know_chunks').countDocuments({})) + ch.length) > MAX_CHUNKS) return { ok: false, error: 'the knowledge index is full. Delete a document first.', docId: doc._id };
  const w = await driveCreateText(db, doc.folderId, `part-${String(n).padStart(3, '0')}.txt`, text);
  if (!w.ok) return { ...w, docId: doc._id };
  const rows = ch.map((c, i) => {
    const slice = text.slice(c.off, c.off + c.len);
    const tk = tokens(slice);
    const freq = new Map<string, number>();
    for (const t of tk) freq.set(t, (freq.get(t) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b2) => b2[1] - a[1]);
    return { _id: `${doc!._id}:${n}:${i}`, docId: doc!._id, part: n, off: c.off, len: c.len, terms: [...new Set(top.map(([t]) => h(t)))].slice(0, 220), kw: top.slice(0, 6).map(([t]) => t).filter((t) => dlp(t).clean) };
  });
  for (const r of rows) await db.collection('know_chunks').insertOne(r);
  const parts = [...doc.parts, { n, fileId: w.id, chars: text.length }];
  const done = parts.length >= doc.partsTotal;
  await db.collection('know_docs').updateOne({ _id: doc._id }, { $set: { parts, chunks: doc.chunks + rows.length, status: done ? 'ready' : 'uploading' } });
  const f2 = dlp(text);
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'knowledge_part', target: doc._id, detail: `${doc.title} part ${n + 1}/${doc.partsTotal}${f2.clean ? '' : ' (contains a secret-like pattern, it will be withheld from the model)'}`.slice(0, 160) });
  return { ok: true, docId: doc._id, done, secretLike: !f2.clean, doc: view({ ...doc, parts, chunks: doc.chunks + rows.length, status: done ? 'ready' : 'uploading' }) };
}

export async function knowEdit(db: any, id: string, b: Doc): Promise<Doc> {
  const set: Doc = {};
  if (b.title !== undefined) { const t = clean(b.title, 80); if (t.length < 2) return { ok: false, error: 'title too short' }; set.title = t; }
  if (b.section !== undefined) set.section = clean(b.section, 30) || 'Books';
  for (const k of ['summary', 'notes']) if (b[k] !== undefined) {
    const v = String(b[k]).slice(0, 4000);
    const f = dlp(v);
    if (!f.clean) return { ok: false, error: `not saved: it looks like a secret (${f.findings.join(', ')})` };
    set[k] = v;
  }
  const r = await db.collection('know_docs').updateOne({ _id: id }, { $set: set });
  if (!r.modifiedCount && !(await db.collection('know_docs').findOne({ _id: id }))) return { ok: false, error: 'not found' };
  return { ok: true };
}

/** Removes the index. The Drive files stay (delete them from FILES with the normal Drive approval). */
export async function knowDelete(db: any, id: string): Promise<Doc> {
  const d = await db.collection('know_docs').findOne({ _id: id });
  if (!d) return { ok: false, error: 'not found' };
  await db.collection('know_chunks').deleteMany({ docId: id });
  await db.collection('know_docs').deleteOne({ _id: id });
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'knowledge_deleted', target: id, detail: `${d.title}: index removed, Drive files kept` });
  return { ok: true };
}

/** Best chunks for a question. Keyword match (no embeddings), then the real text is read back from Drive.
 *  Each returned chunk passes DLP; a secret-like chunk is withheld. */
export async function knowSearch(db: any, query: string, docId?: string, max = 2): Promise<Doc> {
  const q = [...new Set(tokens(String(query).slice(0, 300)))];
  if (!q.length) return { ok: false, error: 'ask with a few specific words' };
  const docs: Doc[] = await db.collection('know_docs').find(docId ? { _id: docId } : {}).toArray();
  const byId = new Map(docs.map((d) => [d._id, d]));
  const results: Doc[] = [];
  // Built-in: JARVIS's own written guide (technical + usage). Elyon: "JARVIS must know everything
  // about itself" - the guide answers like memory when he asks about JARVIS itself, even with empty knowledge.
  {
    const scoredGuide = GUIDE_SECTIONS.map((gs) => {
      const hay = `${gs.title} ${gs.tags} ${gs.lines.join(' ')}`.toLowerCase();
      const hit = q.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
      return { gs, hit };
    }).filter((x) => x.hit >= (q.length > 2 ? 2 : 1)).sort((a, b) => b.hit - a.hit).slice(0, 2);
    for (const { gs } of scoredGuide) {
      results.push({ docId: 'jarvis-guide', doc: 'JARVIS GUIDE (built-in, how JARVIS itself works)', section: gs.title, part: 1, of: 1, text: gs.lines.join(' ').slice(0, RETURN_CHARS) });
    }
  }
  if (!docs.length) {
    await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'knowledge_search', target: 'knowledge', detail: `${q.length} terms, ${results.length} guide chunks returned to the model (user knowledge empty)` });
    return { ok: true, results, note: results.length ? undefined : 'knowledge is empty and the guide has nothing on those words' };
  }
  const chunks: Doc[] = (await db.collection('know_chunks').find(docId ? { docId } : {}).toArray()).filter((c: Doc) => byId.has(c.docId));
  const qh = q.map(h);
  const df = qh.map((x) => chunks.reduce((n, c) => n + (c.terms.includes(x) ? 1 : 0), 0));
  const scored = chunks.map((c) => {
    let s = 0, hit = 0;
    qh.forEach((x, i) => { if (c.terms.includes(x)) { s += Math.log(1 + chunks.length / (1 + df[i])); hit++; } });
    return { c, s: s * (1 + hit / qh.length) };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, Math.min(3, max));
  const cache = new Map<string, string>();
  for (const { c } of scored) {
    const d = byId.get(c.docId) as Doc;
    const part = d.parts.find((p: Doc) => p.n === c.part);
    if (!part) continue;
    if (!cache.has(part.fileId)) {
      const r = await driveReadText(db, part.fileId);
      cache.set(part.fileId, r.ok ? r.text : '');
    }
    const t = cache.get(part.fileId) ?? '';
    if (!t) { results.push({ doc: d.title, part: c.part, error: 'could not read this part from Drive' }); continue; }
    const text = t.slice(c.off, c.off + c.len).slice(0, RETURN_CHARS);
    const f = dlp(text);
    results.push({ docId: d._id, doc: d.title, section: d.section, part: c.part + 1, of: d.partsTotal, text: f.clean ? text : `[withheld by DLP: ${f.findings.join(', ')}]` });
  }
  await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type: 'knowledge_search', target: 'knowledge', detail: `${q.length} terms, ${results.length} chunks returned to the model` });
  return { ok: true, results, note: results.length ? undefined : 'no chunk matched those words (search is by words, not meaning; try other words from the text)' };
}
