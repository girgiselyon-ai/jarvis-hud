import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { openViewer } from './Viewer';

interface Art { id: string; name: string; kind: 'image' | 'text'; mime: string; size: number; source: string; createdAt: string }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const TEXT_EXT: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv' };

const toB64 = (buf: ArrayBuffer): string => {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

interface DFile { id: string; name: string; mime: string; size: number; link: string; mock: boolean; createdAt: string }
interface DStatus { configured: boolean; connected: boolean; email: string | null }
const DRIVE_TYPES = 'image/*,application/pdf,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.txt,.md,.json,.csv';
const fmtSize = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export function FilesPanel() {
  const [items, setItems] = useState<Art[]>([]);
  const [dfiles, setDfiles] = useState<DFile[]>([]);
  const [dst, setDst] = useState<DStatus | null>(null);
  const [prog, setProg] = useState('');
  const [err, setErr] = useState('');
  const [sure, setSure] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?artifacts=1', { headers: authHeaders() });
      if (!r.ok) throw new Error();
      const j = await r.json();
      setItems(j.artifacts ?? []);
      setDfiles(j.drive ?? []);
      setDst(j.status ?? null);
    } catch { setErr('files unavailable'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error ?? 'refused'); return; }
    setErr('');
    setItems(j.artifacts ?? []);
  };
  const view = async (a: Art) => {
    const r = await fetch(`/api/companion?artifact=${encodeURIComponent(a.id)}`, { headers: authHeaders() });
    const j = await r.json();
    if (r.ok) openViewer({ kind: j.kind, name: j.name, mime: j.mime, data: j.data });
    else setErr(j.error ?? 'could not open');
  };
  const dpost = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    return { ok: r.ok, j: await r.json().catch(() => ({})) as Record<string, any> };
  };
  const bigUpload = async (f: File | undefined) => {
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    const mime = f.type || TEXT_EXT[ext] || '';
    setErr('');
    if (!dst?.connected) {
      const r = await dpost({ action: 'drive_mock_save', name: f.name, mime, size: f.size });
      if (!r.ok) setErr(String(r.j.error ?? 'refused')); else setDfiles(r.j.drive ?? []);
      return;
    }
    setProg(`asking Drive for an upload slot...`);
    const s = await dpost({ action: 'drive_upload_session', name: f.name, mime, size: f.size });
    if (!s.ok) { setProg(''); setErr(String(s.j.error ?? 'refused')); return; }
    setProg(`uploading ${f.name} straight to Drive...`);
    try {
      const put = await fetch(String(s.j.url), { method: 'PUT', headers: { 'content-type': mime }, body: f });
      const meta = await put.json();
      if (!put.ok || !meta.id) throw new Error();
      const fin = await dpost({ action: 'drive_finish', id: meta.id });
      if (!fin.ok) throw new Error(String(fin.j.error ?? ''));
      setDfiles(fin.j.drive ?? []);
    } catch (e) { setErr(`upload failed${e instanceof Error && e.message ? ': ' + e.message : ''}`); }
    setProg('');
  };
  const viewDrive = async (d: DFile) => {
    if (d.mock) { setErr('MOCK entry: nothing was stored. Connect Drive in Settings to keep real files.'); return; }
    const r = await fetch(`/api/companion?drivefile=${encodeURIComponent(d.id)}`, { headers: authHeaders() });
    const j = await r.json();
    if (r.ok) openViewer({ kind: j.kind, name: j.name, mime: j.mime, data: j.data, link: d.link });
    else if (d.link) window.open(d.link, '_blank', 'noopener,noreferrer');
    else setErr(String(j.error ?? 'could not open'));
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    const mime = f.type || TEXT_EXT[ext] || '';
    if (f.size > 500_000) { setErr('file too large (max about 500 KB)'); return; }
    const isText = mime.startsWith('text/') || mime === 'application/json';
    const data = isText ? await f.text() : toB64(await f.arrayBuffer());
    await post({ action: 'artifact_save', name: f.name, mime: isText && !(mime in { 'text/markdown': 1, 'text/csv': 1, 'application/json': 1 }) ? 'text/plain' : mime, data });
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">14 // FILES . VIEWER</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">small files in the vault . big files in Google Drive (optional) . view only, nothing is executed</span>
      </div>
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}
      <label className={btn + ' self-start cursor-pointer'}>
        ADD FILE (png, jpg, webp, gif, txt, md, json, csv)
        <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md,.json,.csv" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      <div className="flex flex-col gap-1.5 border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
        <div className="flex items-center justify-between flex-wrap gap-2 font-mono-tech text-[10px] tracking-widest">
          <span className="text-[var(--text-dim)]">BIG FILES . GOOGLE DRIVE {dst?.connected ? <b className="text-[var(--primary)]">CONNECTED{dst.email ? ` . ${dst.email}` : ''}</b> : <b className="text-[var(--alert)]">NOT CONNECTED . MOCK</b>}</span>
          <label className={btn + ' cursor-pointer'}>
            ADD BIG FILE (images, PDF, video, audio, up to 200 MB)
            <input type="file" className="hidden" accept={DRIVE_TYPES} onChange={(e) => { void bigUpload(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        {!dst?.connected && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Drive is off, so big files only create a MOCK placeholder and nothing is stored. Turn Drive on in Settings (SAVE) to keep them for real.</div>}
        {prog && <div className="font-mono-tech text-[11px] text-[var(--primary)]">{prog}</div>}
        {dfiles.map((d) => (
          <div key={d.id} className="flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
            <span>{d.mock ? <b className="text-[var(--alert)]">MOCK </b> : '☁ '}{d.name} . {fmtSize(d.size)} . {d.mime.split('/')[1]} . {d.createdAt.slice(0, 16).replace('T', ' ')}</span>
            <span className="flex gap-1.5">
              <button className={btn} onClick={() => void viewDrive(d)}>{d.mock ? 'INFO' : 'VIEW'}</button>
              {d.link && <a className={btn} href={d.link} target="_blank" rel="noopener noreferrer">OPEN IN DRIVE</a>}
              <button className={btn} onClick={() => { if (sure === d.id) { setSure(''); void dpost({ action: 'drive_delete', id: d.id }).then((r) => { setDfiles(r.j.drive ?? dfiles); if (r.j.note) setErr(String(r.j.note)); }); } else setSure(d.id); }}>{sure === d.id ? 'SURE? DELETE' : 'DELETE'}</button>
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {items.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">no files yet. Add one here, or press SAVE on a device screenshot or output in the COMPANION tab.</div>}
        {items.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
            <span>{a.kind === 'image' ? '▣' : '≡'} {a.name} . {Math.max(1, Math.round(a.size / 1000))} KB . from {a.source} . {a.createdAt.slice(0, 16).replace('T', ' ')}</span>
            <span className="flex gap-1.5">
              <button className={btn} onClick={() => void view(a)}>VIEW</button>
              <button className={btn} onClick={() => { if (sure === a.id) { setSure(''); void post({ action: 'artifact_delete', id: a.id }); } else setSure(a.id); }}>{sure === a.id ? 'SURE? DELETE' : 'DELETE'}</button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
