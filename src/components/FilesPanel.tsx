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

export function FilesPanel() {
  const [items, setItems] = useState<Art[]>([]);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?artifacts=1', { headers: authHeaders() });
      if (!r.ok) throw new Error();
      setItems((await r.json()).artifacts ?? []);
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
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">images and text only . view only, nothing is executed . max 50 files</span>
      </div>
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}
      <label className={btn + ' self-start cursor-pointer'}>
        ADD FILE (png, jpg, webp, gif, txt, md, json, csv)
        <input type="file" className="hidden" accept="image/png,image/jpeg,image/webp,image/gif,.txt,.md,.json,.csv" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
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
