import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from './projects';

export interface Prov {
  id: string;
  name: string;
  category: string;
  credential: { last4: string; status: string } | null;
  policy: Record<string, unknown> & { enabled: boolean; mode: string };
  health?: { lastOk: string | null; ok24h: number; fail24h: number; lastError: { detail: string } | null };
  state: string;
}

export const PROV_LABEL: Record<string, string> = {
  mock_ready: 'MOCK READY',
  mock_disabled: 'OFF . MOCK',
  no_credential: 'NO KEY',
  disabled: 'OFF',
  credential_failed: 'KEY FAILED',
  ready: 'LIVE READY',
};

/** Shared providers state: poll, staged toggles (draft), save. Used by the home card and the cosmos strip. */
export function useProviders() {
  const [provs, setProvs] = useState<Prov[]>([]);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState('');
  const [killed, setKilled] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network', { headers: authHeaders() });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      setProvs(j.providers);
      setKilled(!!j.global?.killSwitch?.active);
      setErr('');
    } catch {
      setErr('gateway unreachable');
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [load]);

  const post = (body: Record<string, unknown>) =>
    fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  const dirty = Object.keys(draft).length > 0;
  const save = async () => {
    for (const id of Object.keys(draft)) {
      const p = provs.find((x) => x.id === id);
      if (p) await post({ action: 'set_provider', provider: id, ...p.policy, enabled: draft[id] });
    }
    await post({ action: 'log_settings_save', scope: 'network', detail: `home toggles:${Object.keys(draft).join('+')}` });
    setDraft({});
    await load();
  };
  const toggle = (p: Prov) => {
    const on = p.id in draft ? draft[p.id] : p.policy.enabled;
    setDraft((d) => (on === p.policy.enabled && !(p.id in d) ? { ...d, [p.id]: !on } : Object.fromEntries(Object.entries(d).filter(([k]) => k !== p.id))));
  };
  const enabledCount = provs.filter((p) => (p.id in draft ? draft[p.id] : p.policy.enabled)).length;
  return { provs, draft, err, killed, dirty, save, toggle, discard: () => setDraft({}), enabledCount };
}
