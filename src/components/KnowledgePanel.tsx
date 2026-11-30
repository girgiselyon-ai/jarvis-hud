import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { splitParts } from '../lib/knowledge';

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
    if (!/\.(txt|md|markdown|text)$/i.test(f.name) && !f.type.startsWith('text/')) { setMsg('text or Markdown files only for now (PDF/EPUB need text extraction first)'); return; }
    await upload(await f.text(), resume?.title ?? (title.trim() || f.name.replace(/\.[^.]+$/, '')), resume?.section ?? section, resume);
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
        <label className={`${btn} cursor-pointer`}>UPLOAD .TXT / .MD<input type="file" accept=".txt,.md,.markdown,text/*" hidden onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <select className={box} value="" onChange={(e) => { if (e.target.value) void fromDrive(e.target.value); }}><option value="">from a Drive text file...</option>{files.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}</select>
      </div>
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
                {d.status !== 'ready' && <label className="text-[var(--primary)] cursor-pointer">RESUME (choose the same file)<input type="file" hidden accept=".txt,.md,.markdown,text/*" onChange={(e) => { void pickFile(e.target.files?.[0], d); e.target.value = ''; }} /></label>}
                <button className="text-[var(--primary)]" onClick={() => setOpen(open?.id === d.id ? null : { id: d.id, summary: d.summary, notes: d.notes, dirty: false })}>{open?.id === d.id ? 'close' : 'summary / notes'}</button>
                <button className="text-[var(--alert)]" onClick={() => void del(d)}>remove</button>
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
