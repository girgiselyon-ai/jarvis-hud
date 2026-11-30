/** Chat "show/open file" and "list folder": view only, no approval, audited server-side. */
import { authHeaders } from './projects';
import { logTerminal } from './store';
import { openViewer } from '../components/Viewer';

interface It { id: string; name: string; mime: string; folder: boolean; size: number; link: string }
async function ls(id?: string): Promise<{ ok: boolean; error?: string; folder?: { id: string; name: string }; items?: It[] }> {
  try {
    const r = await fetch(`/api/companion?drivels=${encodeURIComponent(id ?? '1')}`, { headers: authHeaders() });
    return await r.json();
  } catch { return { ok: false, error: 'Drive link unavailable' }; }
}
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export async function openDriveFile(it: It): Promise<{ status: string; detail: string }> {
  try {
    const r = await fetch(`/api/companion?drivefile=${encodeURIComponent(it.id)}`, { headers: authHeaders() });
    const j = await r.json();
    if (!r.ok || j.ok === false) { logTerminal(`CANNOT OPEN ${it.name}: ${String(j.error ?? 'refused')}`, 'warn'); return { status: 'failed', detail: String(j.error ?? 'could not open') }; }
    openViewer({ kind: j.kind, name: j.name, mime: j.mime, data: j.data, link: j.link, fileId: it.id, size: j.size });
    logTerminal(`OPENED IN VIEWER: ${j.name}`, 'info');
    return { status: 'executed', detail: `Opened "${j.name}" in the viewer popup for the user. Content was not given to you.` };
  } catch { return { status: 'failed', detail: 'Drive link unavailable' }; }
}

/** Empty query lists the root folder in the chat. Otherwise finds a file by id or name (breadth-first through the JARVIS tree) and opens it. */
export async function showDrive(query: string): Promise<{ status: string; detail: string }> {
  const q = query.trim().toLowerCase();
  const root = await ls();
  if (!root.ok) { logTerminal(`DRIVE: ${String(root.error ?? 'unavailable').toUpperCase()}`, 'warn'); return { status: 'failed', detail: String(root.error ?? 'Drive unavailable') }; }
  const print = (f: string, items: It[]) => {
    logTerminal(`DRIVE FOLDER ${f}: ${items.length ? '' : 'empty'}`, 'info');
    for (const i of items) logTerminal(`  ${i.folder ? '[folder]' : '[file]  '} ${i.name}${i.folder ? '' : ` (${kb(i.size)})`}`, 'info');
  };
  if (!q) { print(root.folder?.name ?? 'JARVIS', root.items ?? []); return { status: 'executed', detail: 'Listing shown on screen to the user.' }; }
  const queue: Array<{ id?: string; first?: typeof root }> = [{ first: root }];
  let seen = 0;
  const hits: It[] = [];
  while (queue.length && seen < 25) {
    const cur = queue.shift()!;
    const l = cur.first ?? (await ls(cur.id));
    seen++;
    for (const i of l.items ?? []) {
      if (i.id === query.trim() || (!i.folder && i.name.toLowerCase().includes(q))) hits.push(i);
      if (i.folder) queue.push({ id: i.id });
    }
    if (hits.some((h) => h.id === query.trim() || h.name.toLowerCase() === q)) break;
  }
  const exact = hits.find((h) => h.id === query.trim() || h.name.toLowerCase() === q) ?? hits[0];
  if (!exact) { logTerminal(`NO FILE MATCHING "${query}" IN THE JARVIS FOLDER`, 'warn'); return { status: 'failed', detail: 'no such file in the JARVIS folder' }; }
  if (hits.length > 1 && exact.name.toLowerCase() !== q) logTerminal(`${hits.length} files match "${query}", opening the first: ${exact.name}`, 'info');
  return openDriveFile(exact);
}
