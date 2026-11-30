/**
 * The chat "show / open file" rules, with Drive, the viewer and the terminal log
 * passed in. No imports beyond the pure matching module, so the honest-failure
 * paths can be tested without a browser, React or the network.
 * driveShow.ts wires the real Drive fetch, viewer and terminal to this.
 */
import { listingLines, pickFile, type DriveItem } from './driveMatch';
import { fromOutcome, newReceiptId, receiptLine } from './receipts';

export type It = DriveItem;

export interface Listing { ok: boolean; error?: string; folder?: { id: string; name: string }; items?: It[] }
export interface FilePayload {
  ok: boolean; error?: string; kind?: string; name?: string; mime?: string;
  data?: string; link?: string; size?: number;
}
export interface ViewerItem {
  kind: string; name: string; mime?: string; data?: string; link?: string;
  fileId?: string; size?: number; items?: It[]; path?: string[];
}

export interface Deps {
  ls: (id?: string) => Promise<Listing>;
  openFile: (id: string) => Promise<FilePayload>;
  openViewer: (item: ViewerItem) => Promise<boolean>;
  log: (line: string, level?: 'info' | 'warn' | 'error') => void;
}

export interface Outcome { status: 'executed' | 'failed'; detail: string }

/** Fetch one file and open it, but only report success when the viewer confirms it mounted. */
export async function openFile(it: It, d: Deps): Promise<Outcome> {
  const j = await d.openFile(it.id);
  if (!j.ok) {
    d.log(`CANNOT OPEN ${it.name}: ${String(j.error ?? 'refused')}`, 'warn');
    return { status: 'failed', detail: String(j.error ?? 'could not open') };
  }
  const mounted = await d.openViewer({
    kind: String(j.kind ?? ''), name: String(j.name ?? it.name), mime: j.mime,
    data: j.data, link: j.link, fileId: it.id, size: j.size,
  });
  if (!mounted) {
    d.log(`VIEWER NOT CONFIRMED: ${it.name}`, 'warn');
    return { status: 'failed', detail: 'The file was fetched, but its viewer did not confirm opening. Nothing is confirmed displayed.' };
  }
  d.log(`OPENED IN VIEWER: ${j.name}`, 'info');
  return { status: 'executed', detail: `Opened "${j.name}" in the viewer popup for the user. Content was not given to you.` };
}

/** Empty query lists the root folder in the chat. Otherwise finds a file by id or name and opens it.
 *  Every call ends with one receipt line, so the chat shows what the app confirmed. */
export async function runShow(query: string, d: Deps): Promise<Outcome> {
  const outcome = await runShowInner(query, d);
  d.log(receiptLine({ id: newReceiptId(), action: query.trim() ? 'OPEN FILE' : 'LIST FOLDER', state: fromOutcome(outcome), detail: outcome.detail }));
  return outcome;
}

async function runShowInner(query: string, d: Deps): Promise<Outcome> {
  const q = query.trim().toLowerCase();
  const root = await d.ls();
  if (!root.ok) {
    d.log(`DRIVE: ${String(root.error ?? 'unavailable').toUpperCase()}`, 'warn');
    return { status: 'failed', detail: String(root.error ?? 'Drive unavailable') };
  }
  const print = (f: string, items: It[]) => {
    for (const line of listingLines(f, items).lines) d.log(line, 'info');
  };
  if (!q) {
    print(root.folder?.name ?? 'JARVIS', root.items ?? []);
    const mounted = await d.openViewer({ kind: 'folder', name: root.folder?.name ?? 'JARVIS', data: '', items: root.items ?? [], path: [root.folder?.name ?? 'JARVIS'] });
    return mounted
      ? { status: 'executed', detail: 'The root folder listing is displayed in the viewer. No file was opened or changed.' }
      : { status: 'failed', detail: 'Folder listing was fetched and printed in the terminal, but viewer opening was not confirmed.' };
  }
  const queue: Array<{ id?: string; first?: Listing }> = [{ first: root }];
  let seen = 0;
  const hits: It[] = [];
  while (queue.length && seen < 25) {
    const cur = queue.shift()!;
    const l = cur.first ?? (await d.ls(cur.id));
    seen++;
    for (const i of l.items ?? []) {
      if (i.id === query.trim() || (!i.folder && i.name.toLowerCase().includes(q))) hits.push(i);
      if (i.folder) queue.push({ id: i.id });
    }
    if (hits.some((h) => h.id === query.trim() || h.name.toLowerCase() === q)) break;
  }
  const pick = pickFile(hits, query);
  if (pick.kind === 'ambiguous') {
    d.log(`MULTIPLE FILES MATCH "${query}". USE AN EXACT FILE ID.`, 'warn');
    for (const h of pick.candidates) d.log(`  ${h.name} . ID ${h.id}`, 'info');
    return { status: 'failed', detail: 'More than one file matches. No file opened. Ask the user to select a specific file ID from the displayed matches.' };
  }
  if (pick.kind === 'none') {
    d.log(`NO FILE MATCHING "${query}" IN THE JARVIS FOLDER`, 'warn');
    return { status: 'failed', detail: 'no such file in the JARVIS folder' };
  }
  if (pick.kind === 'partial') d.log(`NAME WAS NOT EXACT: "${query}" -> ${pick.item.name}`, 'warn');
  return openFile(pick.item, d);
}

/** List one folder by id, showing its trail. The viewer's breadcrumb is the only place the path is claimed. */
export async function runOpenFolder(id: string, name: string, d: Deps, trail: string[] = []): Promise<Outcome> {
  const l = await d.ls(id);
  const path = [...trail, name].filter(Boolean);
  if (!l.ok) {
    d.log(`FOLDER: ${String(l.error ?? 'unavailable').toUpperCase()}`, 'warn');
    return { status: 'failed', detail: String(l.error ?? 'That folder could not be listed.') };
  }
  for (const line of listingLines(name, l.items ?? []).lines) d.log(line, 'info');
  const mounted = await d.openViewer({ kind: 'folder', name, data: '', items: l.items ?? [], path });
  const outcome: Outcome = mounted
    ? { status: 'executed', detail: `Folder "${path.join(' / ')}" is displayed in the viewer. ${(l.items ?? []).length} items. Nothing was opened or changed.` }
    : { status: 'failed', detail: 'The folder was listed, but the viewer did not confirm opening it.' };
  d.log(receiptLine({ id: newReceiptId(), action: 'OPEN FOLDER', state: fromOutcome(outcome), detail: outcome.detail }));
  return outcome;
}
