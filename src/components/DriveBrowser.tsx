import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { openViewer } from './Viewer';
import { continueAfterDecision } from '../lib/jarvis';

interface Item { id: string; name: string; mime: string; folder: boolean; size: number; modified: string; link: string }
interface Listing { folder: { id: string; name: string }; path: Array<{ id: string; name: string }>; items: Item[] }
interface Action { id: string; type: string; args: Record<string, unknown>; labels: Record<string, string>; hash: string; status: string; source: string; createdAt: string; result: string | null; desc: string; risk: string }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const TEXT_EXT: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv' };
const fmt = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

const post = async (body: Record<string, unknown>) => {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
};

/** Folder view of the JARVIS folder in Google Drive. Changes proposed by JARVIS wait here for an exact-payload APPROVE. */
export function DriveBrowser({ email }: { email: string | null }) {
  const [cwd, setCwd] = useState<string | undefined>(undefined);
  const [ls, setLs] = useState<Listing | null>(null);
  const [acts, setActs] = useState<Action[]>([]);
  const [err, setErr] = useState('');
  const [prog, setProg] = useState('');
  const [sure, setSure] = useState('');
  const [nf, setNf] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  useEffect(() => { void fetch('/api/companion?drivestatus=1', { headers: authHeaders() }).then((r) => r.json()).then((j) => setFull(!!j.full)).catch(() => undefined); }, []);

  const loadLs = useCallback(async (id?: string) => {
    const r = await fetch(`/api/companion?drivels=${encodeURIComponent(id ?? '1')}`, { headers: authHeaders() });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setLs(j as Listing); setErr(''); } else setErr(String(j.error ?? 'could not list the folder'));
  }, []);
  const loadActs = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?driveactions=1', { headers: authHeaders() });
      if (r.ok) setActs((await r.json()).actions ?? []);
    } catch { /* keep last */ }
  }, []);
  useEffect(() => { void loadLs(cwd); }, [cwd, loadLs]);
  useEffect(() => { void loadActs(); const t = setInterval(() => void loadActs(), 5000); return () => clearInterval(t); }, [loadActs]);

  const decide = async (a: Action, approve: boolean) => {
    const r = await post({ action: 'drive_decide', id: a.id, approve, hash: a.hash });
    if (!r.ok) setErr(String(r.j.error ?? 'refused'));
    else continueAfterDecision(`the Drive action "${a.type}${a.args?.name ? ` ${String(a.args.name)}` : ''}"`, approve);
    setActs(r.j.actions ?? acts);
    await loadLs(cwd);
  };
  /** The user's own click goes through the same queue and audit as a JARVIS proposal. */
  const userAct = async (type: string, args: Record<string, unknown>) => {
    const q = await post({ action: 'drive_queue', source: 'user', type, args });
    if (!q.ok) { setErr(String(q.j.error ?? 'refused')); return; }
    if (q.j.auto) { await loadLs(cwd); return; }
    const list = await (await fetch('/api/companion?driveactions=1', { headers: authHeaders() })).json();
    const a = (list.actions as Action[]).find((x) => x.id === q.j.id);
    if (a) await decide(a, true);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    const mime = f.type || TEXT_EXT[ext] || '';
    setErr('');
    setProg('asking Drive for an upload slot...');
    const s = await post({ action: 'drive_upload_session', name: f.name, mime, size: f.size, parentId: cwd });
    if (!s.ok) { setProg(''); setErr(String(s.j.error ?? 'refused')); return; }
    setProg(`uploading ${f.name} straight to Drive...`);
    try {
      const put = await fetch(String(s.j.url), { method: 'PUT', headers: { 'content-type': mime }, body: f });
      const meta = await put.json();
      if (!put.ok || !meta.id) throw new Error();
      const fin = await post({ action: 'drive_finish', id: meta.id });
      if (!fin.ok) throw new Error(String(fin.j.error ?? ''));
    } catch (e) { setErr(`upload failed${e instanceof Error && e.message ? ': ' + e.message : ''}`); }
    setProg('');
    await loadLs(cwd);
  };
  const view = async (i: Item) => {
    const r = await fetch(`/api/companion?drivefile=${encodeURIComponent(i.id)}`, { headers: authHeaders() });
    const j = await r.json();
    if (r.ok) openViewer({ kind: j.kind, name: j.name, mime: j.mime, data: j.data, link: j.link, fileId: i.id, size: j.size });
    else if (i.link) window.open(i.link, '_blank', 'noopener,noreferrer');
    else setErr(String(j.error ?? 'could not open'));
  };
  const remove = async (i: Item) => {
    if (sure !== i.id) { setSure(i.id); return; }
    setSure('');
    const r = await post({ action: 'drive_delete', id: i.id });
    if (!r.ok) setErr(String(r.j.note ?? 'refused'));
    await loadLs(cwd);
  };
  const waiting = acts.filter((a) => a.status === 'pending_approval');
  const recent = acts.filter((a) => a.status !== 'pending_approval').slice(0, 4);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between flex-wrap gap-2 font-mono-tech text-[10px] tracking-widest">
        <span className="text-[var(--text-dim)]">JARVIS DISK . GOOGLE DRIVE <b className="text-[var(--primary)]">CONNECTED{email ? ` . ${email}` : ''}</b></span>
        <span className="flex gap-1.5 flex-wrap">
          <button className={btn} onClick={() => setNf(nf === null ? '' : null)}>NEW FOLDER</button>
          <label className={btn + ' cursor-pointer'}>
            UPLOAD HERE (any size)
            <input type="file" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </span>
      </div>
      <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">{full ? 'FULL Drive access: JARVIS can browse your whole Drive and lists and reads text on its own. New files and folders inside JARVIS are created at once; every overwrite, move, delete (Trash only) and anything outside JARVIS waits for your APPROVE.' : 'JARVIS sees only the "JARVIS" folder and what it created itself in it. Files you drop in by hand in Drive will not show here. It lists and reads text on its own. Every write, move or delete waits for your APPROVE.'}</div>
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}
      {prog && <div className="font-mono-tech text-[11px] text-[var(--primary)]">{prog}</div>}

      {waiting.map((a) => (
        <div key={a.id} className="rounded-lg border border-[var(--alert)] p-2 flex flex-col gap-1 font-mono-tech text-[11px]">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-[var(--alert)] tracking-widest">APPROVAL NEEDED . {a.type.toUpperCase()} . {a.risk.toUpperCase()} . proposed by {a.source === 'model' ? 'JARVIS' : 'you'}</span>
            <span className="flex gap-1.5">
              <button className={btn} onClick={() => void decide(a, true)}>APPROVE</button>
              <button className={btn} onClick={() => void decide(a, false)}>REJECT</button>
            </span>
          </div>
          <div className="text-[var(--text-dim)]">{a.desc}. Exact payload below. Read all of it before you approve.</div>
          {Object.entries(a.labels).map(([k, v]) => <div key={k} className="text-[var(--text-main)]">{k} = {v}</div>)}
          <pre className="whitespace-pre-wrap break-words bg-black/40 rounded p-1.5 max-h-40 overflow-auto text-[11px]">{JSON.stringify(a.args, null, 2)}</pre>
          <div className="text-[10px] text-[var(--text-dim)]">payload fingerprint {a.hash.slice(0, 12)}. This exact payload and nothing else will run.</div>
        </div>
      ))}
      {recent.map((a) => <div key={a.id} className="font-mono-tech text-[10px] text-[var(--text-dim)]">{a.createdAt.slice(11, 16)} {a.type} ({a.source === 'model' ? 'JARVIS' : 'you'}): {a.status}{a.result ? ` . ${a.result}` : ''}</div>)}

      <div className="flex items-center gap-1 flex-wrap font-mono-tech text-[11px]">
        {(ls?.path ?? []).map((p, i, all) => (
          <span key={p.id} className="flex items-center gap-1">
            {i > 0 && <span className="text-[var(--text-dim)]">/</span>}
            <button className={i === all.length - 1 ? 'text-[var(--primary)]' : 'text-[var(--text-main)] underline'} onClick={() => setCwd(i === 0 ? undefined : p.id)}>{p.name}</button>
          </span>
        ))}
      </div>
      {nf !== null && (
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const n = nf.trim(); if (n) { setNf(null); void userAct('mkdir', { parentId: ls?.folder.id, name: n }); } }}>
          <input autoFocus value={nf} onChange={(e) => setNf(e.target.value)} placeholder="Folder name" maxLength={60} className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1 font-mono-tech text-[11px] outline-none" />
          <button className={btn} type="submit">CREATE</button>
        </form>
      )}
      <div className="flex flex-col gap-1.5">
        {ls && ls.items.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">this folder is empty.</div>}
        {(ls?.items ?? []).map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-2 flex-wrap font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
            {i.folder ? (
              <button className="text-left text-[var(--primary)]" onClick={() => setCwd(i.id)}>▸ {i.name}/</button>
            ) : (
              <span>☁ {i.name} . {fmt(i.size)} . {i.mime.split('/')[1]} . {i.modified.slice(0, 16).replace('T', ' ')}</span>
            )}
            <span className="flex gap-1.5">
              {i.folder ? <button className={btn} onClick={() => setCwd(i.id)}>OPEN</button> : <button className={btn} onClick={() => void view(i)}>VIEW</button>}
              {i.link && <a className={btn} href={i.link} target="_blank" rel="noopener noreferrer">OPEN IN DRIVE</a>}
              <button className={btn} onClick={() => void remove(i)}>{sure === i.id ? 'SURE? TRASH' : 'TRASH'}</button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
