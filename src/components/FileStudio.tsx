import { useEffect, useRef, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { SaveToDestination } from './SaveToDestination';

type Kind = 'txt' | 'md' | 'json' | 'csv' | 'pdf' | 'docx' | 'xlsx' | 'pptx';
const KINDS: { id: Kind; label: string; hint: string; sample: string }[] = [
  { id: 'pdf', label: 'PDF', hint: 'Outline: "# Title", "## Heading", "- bullet", blank line between paragraphs. Latin and Arabic.', sample: '# My report\n\n## Summary\nWrite a paragraph here.\n\n- first point\n- second point' },
  { id: 'docx', label: 'WORD (DOCX)', hint: 'Same outline format as PDF.', sample: '# My memo\n\n## Notes\nWrite a paragraph here.\n\n- first point' },
  { id: 'pptx', label: 'SLIDES (PPTX)', hint: '"# Deck title", then "## Slide title" with "- bullet" lines under it.', sample: '# My deck\n\n## First slide\n- point one\n- point two\n\n## Second slide\n- point' },
  { id: 'xlsx', label: 'SHEET (XLSX)', hint: 'One row per line, columns separated by commas or tabs. First row is the header.', sample: 'item,cost\nHosting,12.5\nDomain,9' },
  { id: 'csv', label: 'CSV', hint: 'One row per line. Cells that start with = + - @ are protected so they cannot run as formulas.', sample: 'name,amount\nExample,10' },
  { id: 'json', label: 'JSON', hint: 'Valid JSON only. It is checked before the file is made.', sample: '{\n  "hello": "world"\n}' },
  { id: 'md', label: 'MARKDOWN', hint: 'Plain Markdown text.', sample: '# Notes\n\n- item' },
  { id: 'txt', label: 'TEXT', hint: 'Plain text.', sample: 'Hello' },
];
interface Built { name: string; mime: string; size: number; sha256: string; pages?: number; note?: string; base64: string; url: string }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';

/** Create a real file from text, preview it, and download it through the browser. Nothing is saved to Drive or a device from here. */
export function FileStudio() {
  const [kind, setKind] = useState<Kind>('pdf');
  const [name, setName] = useState('my-file');
  const [text, setText] = useState(KINDS[0].sample);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [out, setOut] = useState<Built | null>(null);
  const last = useRef<string>('');
  const k = KINDS.find((x) => x.id === kind)!;
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);

  const pick = (id: Kind) => { setKind(id); setText(KINDS.find((x) => x.id === id)!.sample); setOut(null); setErr(''); };
  const make = async () => {
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'studio_build', kind, name, content: text }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { setOut(null); setErr(String(j.error ?? 'Could not create the file.')); return; }
      const bin = atob(j.base64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (last.current) URL.revokeObjectURL(last.current);
      const url = URL.createObjectURL(new Blob([bytes], { type: j.mime }));
      last.current = url;
      setOut({ ...j, url });
    } catch { setErr('The server did not answer. Nothing was created.'); } finally { setBusy(false); }
  };
  const isText = out && /^text\/|json/.test(out.mime);
  const [txtPrev, setTxtPrev] = useState('');
  useEffect(() => { if (out && isText) void fetch(out.url).then((r) => r.text()).then((t) => setTxtPrev(t.slice(0, 4000))); else setTxtPrev(''); }, [out]);

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">FILE STUDIO . CREATE A FILE</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Made on the server, nothing is saved. You download it.</span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="File type">
        {KINDS.map((x) => <button key={x.id} type="button" role="tab" aria-selected={kind === x.id} onClick={() => pick(x.id)} className={`hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest ${kind === x.id ? 'active' : ''}`}>{x.label}</button>)}
      </div>
      <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">{k.hint}</p>
      <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">FILE NAME (no extension, no slashes)
        <input aria-label="File name" className={field} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">CONTENT
        <textarea aria-label="Content" dir="auto" className={`${field} min-h-[160px]`} value={text} maxLength={200000} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={busy || !text.trim()} onClick={() => void make()}>{busy ? 'CREATING...' : 'CREATE PREVIEW'}</button>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">No cost. No provider is called.</span>
      </div>
      {err && <p role="alert" className="font-mono-tech text-[11px] text-[var(--alert)]">FAILED . {err}</p>}
      {out && (
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 flex flex-col gap-2" aria-label="Result">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
            <span className="text-[var(--text-main)]"><b>{out.name}</b> . {out.size.toLocaleString('en-US')} bytes{out.pages ? ` . ${out.pages} page${out.pages > 1 ? 's' : ''}` : ''}</span>
            <span className="text-[var(--alert)]">GENERATED . NOT SAVED ANYWHERE</span>
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)] break-all">sha256 {out.sha256}</div>
          {out.note && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">{out.note}</div>}
          {out.mime === 'application/pdf' && <iframe title="PDF preview" src={out.url} className="w-full h-[420px] rounded border border-[rgba(var(--primary-rgb),0.2)] bg-white" />}
          {isText && <pre dir="auto" className="max-h-[220px] overflow-auto whitespace-pre-wrap font-mono-tech text-[11px] text-[var(--text-main)] bg-black/40 rounded p-2">{txtPrev}</pre>}
          {!out.mime.includes('pdf') && !isText && <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">Office files have no in-app preview yet. Download to open it.</p>}
          <div className="flex flex-wrap gap-2"><a className={btn + ' inline-block'} href={out.url} download={out.name}>DOWNLOAD</a></div>
          <SaveToDestination name={out.name} base64={out.base64} />
        </div>
      )}
    </div>
  );
}
