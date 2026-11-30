import crypto from 'node:crypto';
import { dlp } from './gateway.js';
import { driveCreateText, driveEnsureFolder } from './drive.js';
import { tokens } from './knowledge.js';

type Doc = Record<string, any>;

/** JARVIS's own wiki: linked Markdown pages ([[Page title]]) about what it reads and learns.
 *  Rules: a NEW page from JARVIS is saved as a DRAFT (the brain cannot read drafts). A change to an EXISTING page is only a proposal
 *  that Elyon approves next to the current text. Nothing existing is ever overwritten automatically.
 *  Approved pages are mirrored to Drive JARVIS/wiki as create-only versioned files (slug-v1.md, slug-v2.md ...). */
export const MAX_PAGES = 150;
export const MAX_BODY = 6000;
const MAX_DRAFTS = 20;
const MAX_PENDING = 10;

export const slugOf = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
const clean = (v: unknown, n: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const linksOf = (body: string): string[] => [...new Set([...body.matchAll(/\[\[([^\]\n]{1,80})\]\]/g)].map((m) => slugOf(m[1])).filter(Boolean))];

async function sources(db: any, raw: unknown): Promise<Doc[]> {
  const out: Doc[] = [];
  for (const s of Array.isArray(raw) ? raw.slice(0, 6) : []) {
    const kind = String(s?.kind ?? ''), id = String(s?.id ?? '');
    if (kind === 'core' && await db.collection('core_memory').findOne({ _id: id })) out.push({ kind, id, label: 'core memory entry' });
    else if (kind === 'knowledge') { const d = await db.collection('know_docs').findOne({ _id: id }); if (d) out.push({ kind, id, label: d.title }); }
  }
  return out;
}

function check(title: unknown, body: unknown): { ok: true; title: string; body: string; slug: string } | { ok: false; error: string } {
  const t = clean(title, 80);
  const bd = String(body ?? '').replace(/\r/g, '').trim();
  if (t.length < 2) return { ok: false, error: 'give the page a title' };
  if (bd.length < 5) return { ok: false, error: 'the page is empty' };
  if (bd.length > MAX_BODY) return { ok: false, error: `a page is at most ${MAX_BODY} characters (split it and link the parts)` };
  const f = dlp(t + '\n' + bd);
  if (!f.clean) return { ok: false, error: `not saved: it looks like a secret (${f.findings.join(', ')})` };
  const slug = slugOf(t);
  if (!slug) return { ok: false, error: 'bad title' };
  return { ok: true, title: t, body: bd, slug };
}

const audit = async (db: any, type: string, target: string, detail = '') => { await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) }); };

async function mirror(db: any, p: Doc): Promise<string> {
  const f = await driveEnsureFolder(db, 'wiki');
  if (!f.ok) return `not mirrored to Drive: ${f.error}`;
  const v = (p.driveVersions ?? 0) + 1;
  const w = await driveCreateText(db, f.id, `${p._id}-v${v}.md`, `# ${p.title}\n\n${p.body}\n`);
  if (!w.ok) return `not mirrored to Drive: ${w.error}`;
  await db.collection('wiki_pages').updateOne({ _id: p._id }, { $set: { driveVersions: v, driveId: w.id } });
  return `mirrored to Drive as wiki/${p._id}-v${v}.md`;
}

export async function wikiList(db: any): Promise<Doc> {
  const pages: Doc[] = await db.collection('wiki_pages').find({}).toArray();
  const have = new Set(pages.map((p) => p._id));
  const back = new Map<string, string[]>();
  for (const p of pages) for (const l of p.links ?? []) back.set(l, [...(back.get(l) ?? []), p._id]);
  const proposals: Doc[] = (await db.collection('wiki_proposals').find({ status: 'pending' }).toArray());
  return {
    pages: pages.map((p) => ({ slug: p._id, title: p.title, body: p.body, status: p.status, by: p.by, links: p.links ?? [], broken: (p.links ?? []).filter((l: string) => !have.has(l)), backlinks: back.get(p._id) ?? [], sources: p.sources ?? [], updatedAt: p.updatedAt, driveVersions: p.driveVersions ?? 0 })),
    proposals: proposals.map((x) => ({ id: x._id, slug: x.slug, title: x.title, body: x.body, current: pages.find((p) => p._id === x.slug)?.body ?? null, sources: x.sources ?? [], at: x.at })),
    limits: { pages: MAX_PAGES, body: MAX_BODY },
  };
}

/** Elyon's own create or edit (direct, audited). A new page he writes is approved at once. */
export async function wikiSave(db: any, b: Doc): Promise<Doc> {
  const v = check(b.title, b.body);
  if (!v.ok) return v;
  const col = db.collection('wiki_pages');
  const slug = b.slug ? String(b.slug) : v.slug;
  const cur: Doc | null = await col.findOne({ _id: slug });
  if (b.slug && !cur) return { ok: false, error: 'page not found' };
  if (!cur && (await col.countDocuments({})) >= MAX_PAGES) return { ok: false, error: `the wiki is full (${MAX_PAGES} pages)` };
  const now = new Date().toISOString();
  const src = await sources(db, b.sources);
  if (cur) await col.updateOne({ _id: slug }, { $set: { title: v.title, body: v.body, links: linksOf(v.body), updatedAt: now, status: 'approved', sources: b.sources === undefined ? cur.sources ?? [] : src } });
  else await col.insertOne({ _id: slug, title: v.title, body: v.body, links: linksOf(v.body), status: 'approved', by: 'user', sources: src, createdAt: now, updatedAt: now, driveVersions: 0 });
  await audit(db, cur ? 'wiki_edited' : 'wiki_created', slug, 'by Elyon');
  const page = (await col.findOne({ _id: slug })) as Doc;
  return { ok: true, slug, mirror: await mirror(db, page) };
}

/** JARVIS: new title becomes a DRAFT page; an existing title becomes a pending edit that Elyon must approve. */
export async function wikiPropose(db: any, b: Doc): Promise<Doc> {
  const v = check(b.title, b.body);
  if (!v.ok) return v;
  const col = db.collection('wiki_pages');
  const cur: Doc | null = await col.findOne({ _id: v.slug });
  const src = await sources(db, b.sources);
  const now = new Date().toISOString();
  if (!cur) {
    const all: Doc[] = await col.find({}).toArray();
    if (all.length >= MAX_PAGES) return { ok: false, error: 'the wiki is full' };
    if (all.filter((p) => p.status === 'draft').length >= MAX_DRAFTS) return { ok: false, error: 'too many drafts waiting, Elyon must approve or delete some' };
    await col.insertOne({ _id: v.slug, title: v.title, body: v.body, links: linksOf(v.body), status: 'draft', by: 'model', sources: src, createdAt: now, updatedAt: now, driveVersions: 0 });
    await audit(db, 'wiki_draft_created', v.slug, 'by JARVIS, draft, not readable by the model until approved');
    return { ok: true, kind: 'draft', slug: v.slug };
  }
  const pend: Doc[] = await db.collection('wiki_proposals').find({ status: 'pending' }).toArray();
  if (pend.length >= MAX_PENDING) return { ok: false, error: 'too many proposals waiting, Elyon must decide on some first' };
  const id = 'wp-' + crypto.randomBytes(6).toString('hex');
  await db.collection('wiki_proposals').insertOne({ _id: id, slug: v.slug, title: v.title, body: v.body, sources: src, baseAt: cur.updatedAt, status: 'pending', at: now });
  await audit(db, 'wiki_edit_proposed', v.slug, 'by JARVIS, waiting for Elyon');
  return { ok: true, kind: 'edit', id, slug: v.slug };
}

export async function wikiDecide(db: any, id: string, approve: boolean): Promise<Doc> {
  const pc = db.collection('wiki_proposals');
  const p: Doc | null = await pc.findOne({ _id: id });
  if (!p || p.status !== 'pending') return { ok: false, error: 'proposal is not waiting' };
  if (!approve) { await pc.updateOne({ _id: id }, { $set: { status: 'rejected' } }); await audit(db, 'wiki_edit_rejected', p.slug); return { ok: true }; }
  const col = db.collection('wiki_pages');
  const cur: Doc | null = await col.findOne({ _id: p.slug });
  if (!cur) { await pc.updateOne({ _id: id }, { $set: { status: 'failed' } }); return { ok: false, error: 'the page no longer exists' }; }
  if (cur.updatedAt !== p.baseAt) { await pc.updateOne({ _id: id }, { $set: { status: 'failed' } }); return { ok: false, error: 'the page changed after this proposal. Ask JARVIS to propose again.' }; }
  await col.updateOne({ _id: p.slug }, { $set: { title: p.title, body: p.body, links: linksOf(p.body), updatedAt: new Date().toISOString(), status: 'approved', sources: [...(cur.sources ?? []), ...(p.sources ?? [])].slice(0, 8) } });
  await pc.updateOne({ _id: id }, { $set: { status: 'approved' } });
  await audit(db, 'wiki_edit_approved', p.slug);
  return { ok: true, mirror: await mirror(db, (await col.findOne({ _id: p.slug })) as Doc) };
}

/** Elyon approves a DRAFT page JARVIS created. */
export async function wikiApproveDraft(db: any, slug: string): Promise<Doc> {
  const col = db.collection('wiki_pages');
  const cur: Doc | null = await col.findOne({ _id: slug });
  if (!cur || cur.status !== 'draft') return { ok: false, error: 'not a draft' };
  await col.updateOne({ _id: slug }, { $set: { status: 'approved' } });
  await audit(db, 'wiki_draft_approved', slug);
  return { ok: true, mirror: await mirror(db, { ...cur, status: 'approved' }) };
}

/** Elyon deletes a page (the HUD asks for confirmation). Drive copies stay; delete them in FILES with the normal approval. */
export async function wikiDelete(db: any, slug: string): Promise<Doc> {
  if (!(await db.collection('wiki_pages').findOne({ _id: slug }))) return { ok: false, error: 'not found' };
  await db.collection('wiki_pages').deleteOne({ _id: slug });
  await audit(db, 'wiki_deleted', slug, 'Drive copies kept');
  return { ok: true };
}

/** For the brain: approved pages only, capped, untrusted data. With a slug it reads that page; otherwise the best 3 matches. */
export async function wikiSearch(db: any, query: string, slug?: string): Promise<Doc> {
  const pages: Doc[] = (await db.collection('wiki_pages').find({}).toArray()).filter((p: Doc) => p.status === 'approved');
  const safe = (p: Doc, n: number) => (dlp(p.body).clean ? p.body.slice(0, n) : '[withheld by DLP]');
  if (slug) {
    const p = pages.find((x) => x._id === slugOf(slug) || x._id === slug);
    return p ? { ok: true, pages: [{ slug: p._id, title: p.title, body: safe(p, 3000), links: p.links }] } : { ok: false, error: 'no approved page with that name' };
  }
  const q = [...new Set(tokens(String(query).slice(0, 200)))];
  if (!q.length) return { ok: true, pages: pages.slice(0, 40).map((p) => ({ slug: p._id, title: p.title })), note: 'index of approved pages' };
  const scored = pages.map((p) => {
    const tt = new Set(tokens(p.title)), bt = tokens(p.body);
    let s = 0;
    for (const w of q) { if (tt.has(w)) s += 3; s += Math.min(3, bt.filter((x) => x === w).length); }
    return { p, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3);
  await audit(db, 'wiki_search', 'wiki', `${scored.length} pages returned to the model`);
  return { ok: true, pages: scored.map(({ p }) => ({ slug: p._id, title: p.title, body: safe(p, 1200), links: p.links })), note: scored.length ? undefined : 'no approved page matched' };
}
