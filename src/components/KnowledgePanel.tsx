import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { splitParts } from '../lib/knowledge';
import { MAX_FILE_BYTES, imageToJpeg, readEpub, readPdf, renderPage } from '../lib/extract';

const MAX_OCR_PAGES = 60;
interface Pending { title: string; section: string; kind: 'pdf' | 'images'; pages: string[]; scanned: number[]; pdf?: Awaited<ReturnType<typeof readPdf>>['pdf']; files?: File[] }

interface KDoc { id: string; title: string; section: string; summary: string; notes: string; chars: number; partsDone: number; partsTotal: number; status: string; chunks: number }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

export function KnowledgePanel() {
  const [docs, setDocs] = useState<KDoc[]>([]);
  const [title, setTitle] = useState('');
  const [section, setSection] = useState('Books');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Array<{ _id: string; name: string; mime: string }>>([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<{ id: string; summary: string; notes: string; dirty: boolean } | null>(null);
  const [pend, setPend] = useState<Pending | null>(null);
  const [show, setShow] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Array<{ doc: string; part: number; of: number; text: string }>>([]);
  const refresh = async () => { const { j } = await post({ action: 'know_list' }); setDocs(j.docs ?? []); };
  useEffect(() => {
    void refresh();
    fetch('/api/companion?artifacts=1', { headers: authHeaders() }).then((r) => r.json()).then((j) => setFiles((j.drive ?? []).filter((f: any) => String(f.mime).startsWith('text/') && !f.mock))).catch(() => undefined);
  }, []);

  const upload = async (body: string, docTitle: string, sec: string, resume?: KDoc) => {
    const parts = splitParts(body);
    if (!parts.length) { setMsg('nothing to read'); return; }
    let docId = resume?.id;
    const start = resume ? resume.partsDone : 0;
    if (resume && resume.partsTotal !== parts.length) { setMsg(`this is not the same text (${parts.length} parts, expected ${resume.partsTotal}). Choose the same file.`); return; }
    for (let i = start; i < parts.length; i++) {
      setBusy(`${docTitle}: part ${i + 1}/${parts.length}`);
      const { ok, j } = await post({ action: 'know_part', docId, index: i, text: parts[i], title: docTitle, section: sec, totalChars: body.length, partsTotal: parts.length });
      if (!ok) { setMsg(`stopped at part ${i + 1}: ${String(j.error ?? 'failed')}. You can RESUME it from the list.`); setBusy(''); await refresh(); return; }
      docId = String(j.docId);
      if (j.secretLike) setMsg('part ' + (i + 1) + ' has a secret-like pattern. It is stored but will be withheld from the AI.');
    }
    setBusy('');
    setMsg(`${docTitle} stored in full (${body.length.toLocaleString('en')} characters, ${parts.length} parts in Drive JARVIS/knowledge).`);
    setText(''); setTitle('');
    await refresh();
  };
  const pickFile = async (f: File | undefined, resume?: KDoc) => {
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) { setMsg('file is over 60 MB. Split it first.'); return; }
    const base = resume?.title ?? (title.trim() || f.name.replace(/\.[^.]+$/, ''));
    const sec = resume?.section ?? section;
    try {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        setBusy('reading the PDF in your browser...');
        const r = await readPdf(f, (n, t) => setBusy(`reading PDF page ${n}/${t} in your browser...`));
        setBusy('');
        if (r.scanned.length === 0) { await upload(r.pages.map((t, i) => `[page ${i + 1}]\n${t}`).join('\n\n'), base, sec, resume); return; }
        setShow(false); setPend({ title: base, section: sec, kind: 'pdf', pages: r.pages, scanned: r.scanned, pdf: r.pdf });
        return;
      }
      if (/\.epub$/i.test(f.name)) { setBusy('reading the EPUB in your browser...'); const t = await readEpub(f); setBusy(''); if (t.length < 20) { setMsg('no text found in this EPUB'); return; } await upload(t, base, sec, resume); return; }
    } catch (e) { setBusy(''); setMsg(`could not read this file: ${e instanceof Error ? e.message : 'error'}`); return; }
    if (!/\.(txt|md|markdown|text)$/i.test(f.name) && !f.type.startsWith('text/')) { setMsg('supported: text, Markdown, PDF, EPUB and images'); return; }
    await upload(await f.text(), resume?.title ?? (title.trim() || f.name.replace(/\.[^.]+$/, '')), resume?.section ?? section, resume);
  };
  const pickImages = (fl: FileList | null) => {
    const files = Array.from(fl ?? []).filter((x) => /^image\/(png|jpe?g|webp)$/.test(x.type)).slice(0, MAX_OCR_PAGES);
    if (!files.length) { setMsg('png, jpg or webp images only'); return; }
    setShow(false); setPend({ title: title.trim() || files[0].name.replace(/\.[^.]+$/, ''), section, kind: 'images', pages: [], scanned: files.map((_, i) => i + 1), files });
  };
  const ocr = async (b64: string): Promise<string> => {
    for (let a = 0; a < 2; a++) {
      const { ok, j } = await post({ action: 'know_ocr', consent: true, mime: 'image/jpeg', data: b64 });
      if (ok) return String(j.text);
      if (a === 0) await new Promise((r) => setTimeout(r, 20000));
      else return `[not read: ${String(j.error ?? 'failed')}]`;
    }
    return '';
  };
  const runPending = async (withOcr: boolean) => {
    if (!pend) return;
    const pg = [...pend.pages];
    let failed = 0;
    if (withOcr) {
      const todo = pend.scanned.slice(0, MAX_OCR_PAGES);
      for (let k = 0; k < todo.length; k++) {
        setBusy(`vision brain reading page ${k + 1}/${todo.length}`);
        const n = todo[k];
        const b64 = pend.kind === 'pdf' ? await renderPage(pend.pdf!, n) : await imageToJpeg(pend.files![n - 1]);
        const t = await ocr(b64);
        if (t.startsWith('[not read')) failed++;
        pg[n - 1] = t;
        await new Promise((r) => setTimeout(r, 4500));
      }
    }
    const body = (pend.kind === 'pdf' ? pg.map((t, i) => `[page ${i + 1}]\n${t}`) : pg.map((t, i) => `[image ${i + 1}]\n${t}`)).filter((t) => t.replace(/^\[[^\]]+\]\n?/, '').trim().length > 0).join('\n\n');
    const t = pend.title, s = pend.section, left = Math.max(0, pend.scanned.length - MAX_OCR_PAGES);
    setPend(null); setBusy('');
    if (body.length < 20) { setMsg('nothing could be read'); return; }
    await upload(body, t, s);
    if (failed || (withOcr && left)) setMsg((m) => `${m} ${failed ? `${failed} page(s) could not be read (marked inside the text).` : ''} ${left ? `${left} scanned page(s) beyond the ${MAX_OCR_PAGES}-page limit were skipped.` : ''}`);
  };
  const fromDrive = async (id: string) => {
    const f = files.find((x) => x._id === id);
    if (!f) return;
    setBusy('reading from Drive...');
    const { ok, j } = await post({ action: 'know_from_drive', fileId: id });
    if (!ok) { setBusy(''); setMsg(String(j.error ?? 'could not read that file')); return; }
    if (j.truncated) setMsg('The file is longer than 1.5 million characters, so only the first part was read.');
    await upload(String(j.text), title.trim() || f.name.replace(/\.[^.]+$/, ''), section);
  };
  const save = async () => { if (!open) return; const { ok, j } = await post({ action: 'know_edit', id: open.id, summary: open.summary, notes: open.notes }); setMsg(ok ? 'Saved.' : String(j.error ?? 'refused')); if (ok) setOpen({ ...open, dirty: false }); await refresh(); };
  const del = async (d: KDoc) => { if (!window.confirm(`Remove "${d.title}" from knowledge?\n\nThe search index is deleted. The text files stay in Drive JARVIS/knowledge (delete them in FILES if you want).`)) return; await post({ action: 'know_delete', id: d.id, confirm: true }); await refresh(); };
  const search = async () => { const { j } = await post({ action: 'know_search', query: q }); setFound(j.results ?? []); setMsg(j.error ?? j.note ?? ''); };
  const sections = [...new Set(['Books', 'Notes', 'Articles', ...docs.map((d) => d.section)])];
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">CORE KNOWLEDGE . FULL TEXT IN DRIVE JARVIS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{docs.length}/10 documents . up to 2M characters each</span>
      </div>
      <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Tell JARVIS to read something, or add it here. The whole text is kept in parts in Drive. JARVIS gets back only the 2 best passages per search (by words, not meaning), as data. Needs Drive connected and "new files inside JARVIS" switched on.</span>
      <div className="flex gap-2 flex-wrap">
        <input className={`${box} flex-1 min-w-[160px]`} placeholder="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className={box} list="ksec" value={section} onChange={(e) => setSection(e.target.value)} placeholder="section" /><datalist id="ksec">{sections.map((s) => <option key={s} value={s} />)}</datalist>
      </div>
      <textarea className={`${box} h-20`} placeholder="paste text here (or choose a file below)" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-2 flex-wrap items-center">
        <button className={btn} disabled={!!busy || text.trim().length < 20 || title.trim().length < 2} onClick={() => void upload(text, title.trim(), section)}>STORE PASTED TEXT</button>
        <label className={`${btn} cursor-pointer`}>UPLOAD TXT / MD / PDF / EPUB<input type="file" accept=".txt,.md,.markdown,.pdf,.epub,application/pdf,application/epub+zip,text/*" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <label className={`${btn} cursor-pointer`}>IMAGES (OCR)<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { pickImages(e.target.files); e.target.value = ''; }} /></label>
        <select className={box} value="" onChange={(e) => { if (e.target.value) void fromDrive(e.target.value); }}><option value="">from a Drive text file...</option>{files.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}</select>
      </div>
      {pend && (
        <div className="border border-[var(--primary)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1.5">
          <span className="text-[var(--primary)]">{pend.kind === 'pdf' ? `PDF: ${pend.scanned.length} of ${pend.pages.length} pages have no text (scanned)` : `${pend.scanned.length} image(s)`} . {pend.title}</span>
          <label className="flex items-start gap-1.5 text-[var(--text-main)]"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>SHOW {Math.min(pend.scanned.length, MAX_OCR_PAGES)} {pend.kind === 'pdf' ? 'page' : 'image'}(s) to a vision brain (Gemini, or Llama scout on Groq) so it can read them. The privacy filter (DLP) cannot check images, so only tick this if nothing secret is on them. Free providers may use inputs for training. About 5 seconds per page, so keep this tab open. Max {MAX_OCR_PAGES} pages per document.</span></label>
          <div className="flex gap-2 flex-wrap">
            <button className={btn} disabled={!show || !!busy} onClick={() => void runPending(true)}>READ WITH VISION AND STORE</button>
            {pend.kind === 'pdf' && pend.pages.length > pend.scanned.length && <button className={btn} disabled={!!busy} onClick={() => void runPending(false)}>STORE TEXT PAGES ONLY</button>}
            <button className={btn} disabled={!!busy} onClick={() => setPend(null)}>CANCEL</button>
          </div>
        </div>
      )}
      {busy && <div className="font-mono-tech text-[11px] text-[var(--primary)]">{busy.toUpperCase()} . keep this tab open</div>}
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
      {docs.length === 0 && <div className="font-mono-tech text-xs text-[var(--text-dim)]">No knowledge yet.</div>}
      {sections.filter((s) => docs.some((d) => d.section === s)).map((s) => (
        <div key={s} className="flex flex-col gap-1.5">
          <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">KNOWLEDGE / {s.toUpperCase()}</span>
          {docs.filter((d) => d.section === s).map((d) => (
            <div key={d.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
              <div className="flex gap-3 flex-wrap items-center">
                <span className="text-[var(--text-main)] font-bold">{d.title}</span>
                <span className="text-[var(--text-dim)]">{d.chars.toLocaleString('en')} chars . {d.chunks} chunks . {d.status === 'ready' ? 'READY' : `UPLOADING ${d.partsDone}/${d.partsTotal}`}</span>
                {d.status !== 'ready' && <label className="text-[var(--primary)] cursor-pointer">RESUME (choose the same file)<input type="file" hidden accept=".txt,.md,.markdown,.pdf,.epub,text/*" onChange={(e) => { void pickFile(e.target.files?.[0], d); e.target.value = ''; }} /></label>}
                <button className="text-[var(--primary)]" onClick={() => setOpen(open?.id === d.id ? null : { id: d.id, summary: d.summary, notes: d.notes, dirty: false })}>{open?.id === d.id ? 'close' : 'summary / notes'}</button>
                <button className="text-[var(--alert)]" onClick={() => { if (window.confirm('Remove this from knowledge? JARVIS stops searching it and it cannot be restored.')) void del(d); }}>remove</button>
              </div>
              {open?.id === d.id && (
                <div className="flex flex-col gap-1">
                  <textarea className={`${box} h-16`} placeholder="summary (you or JARVIS through the wiki)" value={open.summary} onChange={(e) => setOpen({ ...open, summary: e.target.value, dirty: true })} />
                  <textarea className={`${box} h-16`} placeholder="notes" value={open.notes} onChange={(e) => setOpen({ ...open, notes: e.target.value, dirty: true })} />
                  <div className="flex gap-2 items-center">{open.dirty && <span className="text-[var(--alert)]">UNSAVED CHANGES</span>}<button className={btn} disabled={!open.dirty} onClick={() => void save()}>SAVE</button><button className={btn} disabled={!open.dirty} onClick={() => setOpen({ id: d.id, summary: d.summary, notes: d.notes, dirty: false })}>DISCARD</button></div>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      <div className="flex gap-2 flex-wrap">
        <input className={`${box} flex-1 min-w-[200px]`} placeholder="test a search: a few words from the text" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
        <button className={btn} onClick={() => void search()}>SEARCH</button>
      </div>
      {found.map((x, i) => <div key={i} className="font-mono-tech text-[11px] text-[var(--text-dim)] border-l-2 border-[var(--primary)] pl-2 whitespace-pre-wrap"><b>{x.doc} . part {x.part}/{x.of}</b>{'\n'}{x.text.slice(0, 600)}</div>)}
    </div>
  );
}
