import { useEffect, useMemo, useState } from 'react';
import { authHeaders, listRegistry } from '../lib/projects';

interface Tool { id: string; name: string; sub: string; state: 'connected' | 'off' | 'draft'; note?: string }

/**
 * The tool armory: every tool JARVIS may call, one card each, with whether it is connected and
 * what it can do. Read-only here - connecting and allowing still happens in the MCP and helpers
 * panels, because a card that claims a tool is connected when it is not would be a lie.
 */
export function ToolArmory() {
  const [tools, setTools] = useState<Tool[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'mcp_list' }) });
        const j = await r.json();
        if (!live) return;
        const servers: any[] = (j?.servers ?? []) as any[];
        const reg = listRegistry();
        const rows: Tool[] = [
          ...servers.map((s) => ({
            id: 'mcp:' + String(s.name),
            name: String(s.name),
            sub: `${(s.allow ?? []).length} allowed tool(s)`,
            state: (s.mode === 'live' ? 'connected' : 'off') as Tool['state'],
            note: s.mode === 'live' ? 'live' : 'not connected',
          })),
          ...reg.filter((x) => x.kind === 'skill').map((x) => ({
            id: 'skill:' + x.id,
            name: String(x.name ?? x.id),
            sub: 'skill',
            state: (x.status === 'approved' ? 'connected' : 'draft') as Tool['state'],
            note: x.status === 'approved' ? 'approved' : 'draft',
          })),
        ];
        setTools(rows);
      } catch {
        if (live) setErr('the tool list could not be read just now');
      }
    })();
    return () => { live = false; };
  }, [tries]);

  const list = useMemo(() => {
    const all = tools ?? [];
    const k = q.trim().toLowerCase();
    return k ? all.filter((t) => (t.name + ' ' + t.sub).toLowerCase().includes(k)) : all;
  }, [tools, q]);

  return (
    <div className="cv-section">
      <div className="cv-win-head" style={{ border: 0, background: 'transparent', padding: 0 }}>
        <span className="cv-win-title">Tool armory</span>
        <span className="cv-win-sub">{tools ? `${tools.filter((t) => t.state === 'connected').length} connected of ${tools.length}` : err ? 'unavailable right now' : 'reading…'}</span>
        <span className="cv-spacer" />
        <input className="cv-input" style={{ maxWidth: 260 }} placeholder="Search tools" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tools" />
      </div>
      {err && (
        <div className="cv-state">
          <div className="cv-card-title">The tool list could not be read</div>
          <div className="cv-card-sub">{err}. Nothing is lost: the servers and their allowed tools are still stored on the server.</div>
          <button type="button" className="cv-btn cv-btn-primary" onClick={() => { setErr(''); setTools(null); setTries((n) => n + 1); }}>Try again</button>
        </div>
      )}
      {!tools && !err && <div className="cv-loading">Reading the tool list from the server…</div>}
      {tools && list.length === 0 && (
        <div className="cv-state">
          <div className="cv-card-title">{q ? `No tool matches “${q}”` : 'No tools added yet'}</div>
          <div className="cv-card-sub">{q ? 'Clear the search to see everything again.' : 'Add a server below; it stays off until you allow its tools.'}</div>
          {q && <button type="button" className="cv-btn" onClick={() => setQ('')}>Clear search</button>}
        </div>
      )}
      <div className="cv-grid">
        {list.map((t) => (
          <div key={t.id} className="cv-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="cv-card-title">{t.name}</span>
              <span className="cv-spacer" />
              <span className={`cv-chip ${t.state === 'connected' ? 'cv-chip-good' : t.state === 'draft' ? 'cv-chip-warn' : ''}`}>{t.note}</span>
            </div>
            <span className="cv-card-sub">{t.sub}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
