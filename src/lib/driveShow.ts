/** Chat "show/open file" and "list folder": view only, no approval, audited server-side. */
import { authHeaders } from './projects';
import { logTerminal } from './store';
import { openViewerConfirmed } from '../components/Viewer';
import { runShow, runOpenFolder, openFile, type Deps, type FilePayload, type It, type Listing, type Outcome } from './driveOpen';

async function ls(id?: string): Promise<Listing> {
  try {
    const r = await fetch(`/api/companion?drivels=${encodeURIComponent(id ?? '1')}`, { headers: authHeaders() });
    return await r.json();
  } catch { return { ok: false, error: 'Drive link unavailable' }; }
}

async function fetchFile(id: string): Promise<FilePayload> {
  try {
    const r = await fetch(`/api/companion?drivefile=${encodeURIComponent(id)}`, { headers: authHeaders() });
    const j = await r.json();
    if (!r.ok || j.ok === false) return { ok: false, error: String(j?.error ?? 'refused') };
    return { ok: true, ...j };
  } catch { return { ok: false, error: 'Drive link unavailable' }; }
}

const real: Deps = {
  ls,
  openFile: fetchFile,
  openViewer: (item) => openViewerConfirmed(item as unknown as Parameters<typeof openViewerConfirmed>[0]),
  log: (line, level) => { logTerminal(line, (level ?? 'info') as Parameters<typeof logTerminal>[1]); },
};

export function openDriveFile(it: It, deps: Partial<Deps> = {}): Promise<Outcome> {
  return openFile(it, { ...real, ...deps });
}

export function showDrive(query: string, deps: Partial<Deps> = {}): Promise<Outcome> {
  return runShow(query, { ...real, ...deps });
}

export function openFolder(id: string, name: string, trail: string[] = [], deps: Partial<Deps> = {}): Promise<Outcome> {
  return runOpenFolder(id, name, { ...real, ...deps }, trail);
}
