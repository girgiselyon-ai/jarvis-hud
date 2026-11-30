import { useEffect, useState } from 'react';

export interface ViewItem { kind: 'image' | 'text' | 'pdf' | 'embed' | 'folder'; path?: string[]; requestId?: string; items?: {id:string;name:string;folder:boolean;mime:string;size:number;link:string}[]; name: string; mime?: string; data: string; link?: string; fileId?: string; size?: number }
const PLAYABLE = (m = '') => m.startsWith('video/') || m.startsWith('audio/') || m === 'application/pdf' || m.startsWith('application/vnd.') || m.startsWith('application/msword');
const pdfUrl = (b64: string): string => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([u], { type: 'application/pdf' }));
};
export const openViewer = (item: ViewItem): void => {
  window.dispatchEvent(new CustomEvent('jarvis:view', { detail: item }));
};

/** Success is acknowledged only after the viewer mounts this exact request. */
export function openViewerConfirmed(item:ViewItem,timeoutMs=4000):Promise<boolean>{
  const requestId=crypto.randomUUID();
  return new Promise(resolve=>{
    const done=(ok:boolean)=>{clearTimeout(timer);window.removeEventListener('jarvis:view:mounted',on);resolve(ok);};
    const on=(e:Event)=>{if((e as CustomEvent).detail?.requestId===requestId)done(true);};
    const timer=setTimeout(()=>done(false),timeoutMs);
    window.addEventListener('jarvis:view:mounted',on);openViewer({...item,requestId});
  });
}

/** Glass viewer. Images are drawn as inert pixels, text as plain text. Nothing here is ever run or parsed as HTML. */
export function Viewer() {
  const [item, setItem] = useState<ViewItem | null>(null);
  useEffect(() => {
    const on = (e: Event) => setItem((e as CustomEvent<ViewItem>).detail);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setItem(null); };
    window.addEventListener('jarvis:view', on);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('jarvis:view', on); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(()=>{if(item?.requestId)window.dispatchEvent(new CustomEvent('jarvis:view:mounted',{detail:{requestId:item.requestId}}));},[item]);
  if (!item) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/55" onClick={() => setItem(null)} role="dialog" aria-label={`Viewer: ${item.name}`}>
      <div className="glass-card w-[min(900px,96vw)] max-h-[88vh] flex flex-col gap-2 overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px]">
          <span className="font-orbitron tracking-widest text-[var(--primary)] truncate">VIEWER . {item.name}</span>
          <button type="button" className="hud-btn px-2 py-0.5 text-[10px]" onClick={() => setItem(null)}>CLOSE</button>
        </div>
        <div className="overflow-auto flex-1 min-h-[120px]">
          {item.kind === 'folder' ? (<div className="font-mono-tech text-xs flex flex-col gap-2"><p className="text-[var(--primary)] break-words">{(item.path?.length ? item.path.join(' / ') : item.name)}</p><p>{item.items?.length??0} items in this folder. Listing only; nothing executed.</p>{!item.items?.length&&<p>This folder is empty.</p>}{item.items?.map(f=><div key={f.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded p-3 break-words">{f.folder?'FOLDER':'FILE'} . {f.name}{!f.folder&&<span className="text-[var(--text-dim)]"> . {Math.round(f.size/1024)} KB</span>}{f.folder&&<button type="button" className="hud-btn ml-2 px-2 py-0.5 text-[10px]" onClick={()=>window.dispatchEvent(new CustomEvent('jarvis:folder:open',{detail:{id:f.id,name:f.name,path:[...(item.path??[]),f.name]}}))}>OPEN FOLDER</button>}</div>)}<p className="text-[var(--text-dim)]">Use /open followed by an exact filename or ID to open a file.</p></div>) : item.kind === 'embed' ? (
            <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
              <div className="rounded bg-black/40 p-2">{item.name}<br /><span className="text-[var(--text-dim)]">{item.mime ?? 'unknown type'}{item.size ? ` . ${(item.size / 1048576).toFixed(item.size > 1048576 ? 1 : 3)} MB` : ''}</span></div>
              {item.fileId && PLAYABLE(item.mime) ? (
                <iframe title={item.name} src={`https://drive.google.com/file/d/${encodeURIComponent(item.fileId)}/preview`} sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerPolicy="no-referrer" allow="fullscreen" className="w-full h-[60vh] rounded border-0 bg-black" />
              ) : (
                <div className="text-[var(--text-dim)]">No inline preview for this type. It is never opened or run here. Use OPEN IN DRIVE or DOWNLOAD.</div>
              )}
              {item.fileId && <a href={`https://drive.google.com/uc?export=download&id=${encodeURIComponent(item.fileId)}`} target="_blank" rel="noopener noreferrer" className="hud-btn self-start px-2 py-0.5 text-[10px]">DOWNLOAD</a>}
            </div>
          ) : item.kind === 'image' ? (
            <img alt={item.name} src={`data:${item.mime ?? 'image/png'};base64,${item.data}`} className="max-w-full mx-auto rounded" />
          ) : item.kind === 'pdf' ? (
            <embed type="application/pdf" src={pdfUrl(item.data)} className="w-full h-[70vh] rounded" />
          ) : (
            <pre className="whitespace-pre-wrap break-words font-mono-tech text-[12px] text-[var(--text-main)] bg-black/40 rounded p-2">{item.data}</pre>
          )}
        </div>
        {item.link && <a href={item.link} target="_blank" rel="noopener noreferrer" className="hud-btn self-start px-2 py-0.5 font-mono-tech text-[10px]">OPEN IN DRIVE</a>}
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">view only . nothing in this file is executed . Esc closes</div>
      </div>
    </div>
  );
}
