import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { openDriveFile } from '../lib/driveShow';
import type { It } from '../lib/driveOpen';

const size = (n?: number): string => (!n ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/**
 * The FILES planet opens a file where you already are: it lists what is in the JARVIS folder and
 * opens the one you pick in the viewer, over the cosmos. View only - reading a file needs no
 * approval, and the open is logged server-side the same way the FILES tab logs it.
 */
export function PlanetFileList({ limit = 8 }: { limit?: number }) {
  const [items, setItems] = useState<It[]>([]);
  const [note, setNote] = useState('reading Drive...');
  const [err, setErr] = useState('');
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch('/api/companion?drivels=1', { headers: authHeaders() });
        const j = await r.json();
        if (!live) return;
        if (!r.ok || j.ok === false) { setNote(String(j?.error ?? 'Drive is not connected')); return; }
        const list = ((j.items ?? []) as It[]).filter((x) => !x.folder).slice(0, limit);
        setItems(list);
        setNote(list.length ? '' : 'nothing in the JARVIS folder yet');
      } catch {
        if (live) setNote('Drive link unavailable');
      }
    })();
    return () => { live = false; };
  }, [limit, tries]);

  return (
    <div className="planet-files">
      {(note || err) && !items.length && (
        <div className="cv-state">
          <div className="cv-card-title">{err ? 'This file did not open' : 'Nothing to show yet'}</div>
          <div className="cv-card-sub">{err || note}</div>
          <button type="button" className="cv-btn cv-btn-primary" onClick={() => { setErr(''); setNote('reading Drive...'); setTries((n) => n + 1); }}>Try again</button>
        </div>
      )}
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          className="planet-file"
          title={`Open ${i.name} over the cosmos (view only)`}
          onClick={() => {
            setErr('');
            void openDriveFile(i).then((o) => { if (o.status === 'failed') setErr(String(o.detail).slice(0, 90)); });
          }}
        >
          <span className="planet-file-name">{i.name}</span>
          <span className="planet-file-size">{size(i.size)}</span>
        </button>
      ))}
    </div>
  );
}
