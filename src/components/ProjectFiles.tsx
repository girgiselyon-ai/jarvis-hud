import { useCallback, useEffect, useState } from 'react';
import { authHeaders, noteProjectEvent, proposeFact, updateProject, type Project } from '../lib/projects';
import { reportResult } from '../lib/toast';
import { openViewer } from './Viewer';

interface Item { id: string; name: string; mime: string; folder: boolean; size: number; modified: string; link: string }
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest disabled:opacity-40';
const DRIVE_TYPES = 'image/*,application/pdf,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.txt,.md,.json,.csv';
const TEXT_EXT: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv' };
const isText = (mime: string): boolean => mime.startsWith('text/') || mime === 'application/json';
const fmt = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

const post = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
};

/** Files of one project, kept in JARVIS/<project> on the user's Drive. Every step is his press: create the folder, upload a file, index it (index = a memory proposal he still approves). */
export function ProjectFiles({ project }: { project: Project }) {
  const folder = project.driveFolder;
  const [items, setItems] = useState<Item[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [staged, setStaged] = useState<File | null>(null);

  const load = useCallback(async () => {
    if (!folder) return;
    const r = await fetch(`/api/companion?drivels=${encodeURIComponent(folder.id)}`, { headers: authHeaders() });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setItems((j.items ?? []) as Item[]); setErr(''); } else setErr(String(j.error ?? 'could not list the folder'));
  }, [folder]);
  useEffect(() => { setItems([]); setStaged(null); void load(); }, [project.id, load]);

  const create = async () => {
    setBusy('creating the folder...');
    const r = await post({ action: 'drive_project_folder', name: project.name });
    setBusy('');
    if (!r.ok) { setErr(String(r.j.error ?? 'refused')); reportResult(`Folder NOT created: ${String(r.j.error ?? 'refused').slice(0, 80)}`, false); return; }
    updateProject(project.id, { driveFolder: { id: String(r.j.id), name: String(r.j.name) } }, 'user');
    noteProjectEvent(project.id, `The user created the project's Drive folder JARVIS/${String(r.j.name)}.`);
    reportResult(`Drive folder ready: JARVIS/${String(r.j.name)}`);
  };
  const upload = async () => {
    const f = staged;
    if (!f || !folder) return;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    const mime = f.type || TEXT_EXT[ext] || '';
    setErr('');
    setBusy('asking Drive for an upload slot...');
    const s = await post({ action: 'drive_upload_session', name: f.name, mime, size: f.size, parentId: folder.id });
    if (!s.ok) { setBusy(''); setErr(String(s.j.error ?? 'refused')); reportResult(`NOT uploaded: ${f.name} (${String(s.j.error ?? 'refused').slice(0, 80)})`, false); return; }
    setBusy(`uploading ${f.name} straight to Drive...`);
    try {
      const put = await fetch(String(s.j.url), { method: 'PUT', headers: { 'content-type': mime }, body: f });
      const meta = await put.json();
      if (!put.ok || !meta.id) throw new Error('Drive did not confirm the file');
      const fin = await post({ action: 'drive_finish', id: meta.id });
      if (!fin.ok) throw new Error(String(fin.j.error ?? 'could not verify'));
      noteProjectEvent(project.id, `The user uploaded the file "${f.name}" to the project's Drive folder.`);
      reportResult(`Uploaded to JARVIS/${folder.name}: ${f.name} (${fmt(f.size)})`);
      setStaged(null);
    } catch (e) { setErr(`upload failed${e instanceof Error && e.message ? ': ' + e.message : ''}`); reportResult(`NOT uploaded: ${f.name}`, false); }
    setBusy('');
    await load();
  };
  const open = async (i: Item) => {
    const r = await fetch(`/api/companion?drivefile=${encodeURIComponent(i.id)}`, { headers: authHeaders() });
    const j = await r.json().catch(() => ({}));
    if (r.ok) openViewer({ kind: j.kind, name: j.name, mime: j.mime, data: j.data, link: j.link, fileId: i.id, size: j.size });
    else if (i.link) window.open(i.link, '_blank', 'noopener,noreferrer');
    else setErr(String(j.error ?? 'could not open'));
  };
  /** Index = JARVIS proposes a memory entry about the file. Nothing enters memory until the user approves it. The excerpt is the file's own first text, not a model summary. */
  const index = async (i: Item) => {
    let text = `File in the project's Drive folder: ${i.name} (${i.mime}, ${fmt(i.size)}).`;
    if (isText(i.mime)) {
      const r = await post({ action: 'know_from_drive', fileId: i.id });
      if (!r.ok || typeof r.j.text !== 'string') { reportResult(`NOT indexed: ${i.name} could not be read`, false); return; }
      const ex = r.j.text.replace(/\s+/g, ' ').trim().slice(0, 300);
      if (ex) text += ` Starts with: "${ex}"`;
    }
    if (proposeFact(text, project.id)) reportResult(`Index proposal for ${i.name} is waiting for your approval in the bell.`);
    else reportResult(`NOT indexed: ${i.name}`, false);
  };

  if (!folder) {
    return (
      <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
        <span className="text-[10px] tracking-widest text-[var(--text-dim)]">FILES . this project's folder on your Google Drive</span>
        <span className="text-[var(--text-dim)]">No folder yet. CREATE FOLDER makes <b>JARVIS/{project.name}</b> on your Drive (or reuses it if it exists). Nothing is created until you press it. Drive must be connected in Settings.</span>
        <div className="flex gap-2 items-center"><button type="button" className={btn} disabled={!!busy} onClick={() => void create()}>CREATE FOLDER</button>{busy && <span>{busy}</span>}{err && <span className="text-[var(--danger,#ff2a55)]">{err}</span>}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-[10px] tracking-widest text-[var(--text-dim)]">FILES . Drive: JARVIS/{folder.name}</span>
        <span className="flex gap-1.5">
          <label className={`${btn} cursor-pointer`}>CHOOSE FILE<input type="file" className="hidden" accept={DRIVE_TYPES} onChange={(e) => { setStaged(e.target.files?.[0] ?? null); e.target.value = ''; }} /></label>
          <button type="button" className={btn} onClick={() => void load()}>REFRESH</button>
        </span>
      </div>
      {staged && (
        <div className="hud-panel p-2 flex items-center gap-2 flex-wrap" data-upload-confirm>
          <span className="text-[var(--text-main)]">Upload <b>{staged.name}</b> ({fmt(staged.size)}) to JARVIS/{folder.name}?</span>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void upload()}>UPLOAD</button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => setStaged(null)}>CANCEL</button>
        </div>
      )}
      {busy && <span className="text-[var(--primary)]">{busy}</span>}
      {err && <span className="text-[var(--danger,#ff2a55)]">{err}</span>}
      {items.length === 0 && !err && <span className="text-[var(--text-dim)]">The folder is empty. Files appear here after you upload them.</span>}
      {items.map((i) => (
        <div key={i.id} className="flex items-center justify-between gap-2 border-b border-[rgba(var(--primary-rgb),0.12)] py-1">
          <span className="truncate text-[var(--text-main)]">{i.folder ? '[folder] ' : ''}{i.name} <span className="text-[var(--text-dim)]">{i.folder ? '' : fmt(i.size)}</span></span>
          {!i.folder && <span className="flex gap-1 shrink-0"><button type="button" className={btn} onClick={() => void open(i)}>OPEN</button><button type="button" className={btn} onClick={() => void index(i)} title="JARVIS proposes a memory entry about this file; you approve it in the bell">INDEX</button></span>}
        </div>
      ))}
      <span className="text-[10px] text-[var(--text-dim)]">Only files JARVIS uploads here are listed (current Drive access). INDEX proposes a memory entry that waits for your approval.</span>
    </div>
  );
}
