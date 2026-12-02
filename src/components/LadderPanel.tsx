import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { ImageChainPanel } from './ImageChainPanel';

interface Prov { id: string; name: string; category: string; registry?: boolean; baseUrl?: string; model?: string; state: string; local?: boolean }

const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const ELIGIBLE = (_p: Prov) => true;

export function LadderPanel() {
  const [provs, setProvs] = useState<Prov[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [brain, setBrain] = useState('groq');
  const [gem, setGem] = useState<{ models: string[]; search: string[] }>({ models: [], search: [] });
  const [search, setSearch] = useState<string[]>([]);
  const [searchDraft, setSearchDraft] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) {
      setErr(j.error ?? 'request refused');
      return false;
    }
    setErr('');
    apply(j);
    return true;
  };
  const apply = (j: any) => {
    setProvs((j.providers ?? []).filter((p: { category?: string }) => p.category !== "image" && p.category !== "search"));
    setSaved(j.ladder ?? []);
    setBrain(j.brain ?? 'groq');
    if (j.gemini) setGem(j.gemini);
    if (Array.isArray(j.searchLadder)) setSearch(j.searchLadder);
  };
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network', { headers: authHeaders() });
      if (!r.ok) throw new Error();
      apply(await r.json());
    } catch {
      setErr('network link unavailable');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const order = draft ?? saved;
  const name = (id: string) => provs.find((p) => p.id === id)?.name ?? id;
  const dirty = draft !== null;
  const move = (i: number, d: number) => {
    const o = [...order];
    const j = i + d;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    setDraft(o);
  };
  const candidates = provs.filter((p) => ELIGIBLE(p) && !order.includes(p.id) && p.id !== brain);
  const saveLadder = async () => {
    if (await post({ action: 'ladder_save', order })) {
      await post({ action: 'log_settings_save', scope: 'ladder', detail: order.join('>') || 'empty' });
      setDraft(null);
    }
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3 mt-3 sm:mt-4">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">MODEL LADDER . PROVIDER REGISTRY</span>
        <span className="font-mono-tech text-[10px] text-[var(--accent)]">{err}</span>
      </div>

      <div className="font-mono-tech text-[11px] flex flex-col gap-1.5">
        <div className="text-[var(--text-dim)]">When the selected brain fails, JARVIS walks this chain in your order: every Gemini model first (inside the Gemini slot), then the providers below, with Groq wherever you put it. Every miss is logged and shown, never silent.</div>
        <div className="flex items-center gap-2 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
          <span className="text-[var(--primary)]">1</span><span>{name(brain)} (selected brain)</span>
        </div>
        {order.map((id, i) => (
          <div key={id} className="flex items-center gap-2 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
            <span className="text-[var(--primary)]">{i + 2}</span><span className="flex-1">{name(id)}</span>
            <button type="button" className={btn} onClick={() => move(i, -1)}>UP</button>
            <button type="button" className={btn} onClick={() => move(i, 1)}>DOWN</button>
            <button type="button" className={btn} onClick={() => setDraft(order.filter((x) => x !== id))}>REMOVE</button>
          </div>
        ))}
        {!order.includes('groq') && (
          <div className="flex items-center gap-2 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)] text-[var(--text-dim)]">
            <span>{order.length + 2}</span><span>Groq (last resort, not in the ladder: add it to give it a real place)</span>
          </div>
        )}
        {gem.models.length > 0 && (
          <div className="bg-black/20 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.12)] text-[10px] text-[var(--text-dim)]">
            <b className="text-[var(--primary)]">GEMINI MODELS (in order, inside the Gemini slot):</b> {gem.models.join(' > ')}
            {gem.search.length > 0 && <div className="mt-0.5"><b className="text-[var(--primary)]">SEARCH:</b> {gem.search.join(' > ')} (then Tavily)</div>}
          </div>
        )}
        <div className="flex items-center gap-2 flex-wrap">
          {candidates.map((p) => (
            <button key={p.id} type="button" className={btn} onClick={() => setDraft([...order, p.id])}>+ {p.name}</button>
          ))}
          <span className="ml-auto" />
          {dirty && <span className="text-[var(--accent)] text-[10px]">unsaved changes</span>}
          <button type="button" className={btn} disabled={!dirty} onClick={() => setDraft(null)}>DISCARD</button>
          <button type="button" className={btn} disabled={!dirty} onClick={() => void saveLadder()}>SAVE</button>
        </div>
      </div>

      <div className="panel-header pb-1 font-orbitron text-[11px] tracking-widest text-[var(--primary)]">SEARCH ORDER</div>
      <div className="font-mono-tech text-[11px] flex flex-col gap-1.5">
        <div className="text-[var(--text-dim)]">Web search tries these providers in this order. Inside Gemini every search model is tried first (see the list above), then the next provider.</div>
        {(searchDraft ?? search).map((id, i) => (
          <div key={id} className="flex items-center gap-2 bg-black/30 px-2.5 py-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.15)]">
            <span className="text-[var(--primary)]">{i + 1}</span><span className="flex-1">{id === 'gemini' ? 'Google Gemini grounding' : 'Tavily'}</span>
            <button type="button" className={btn} onClick={() => { const o = [...(searchDraft ?? search)]; const j = i - 1; if (j < 0) return; [o[i], o[j]] = [o[j], o[i]]; setSearchDraft(o); }}>UP</button>
            <button type="button" className={btn} onClick={() => { const o = [...(searchDraft ?? search)]; const j = i + 1; if (j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setSearchDraft(o); }}>DOWN</button>
          </div>
        ))}
        <div className="flex items-center gap-2 flex-wrap">
          {searchDraft !== null && <span className="text-[var(--accent)] text-[10px]">unsaved changes</span>}
          <span className="ml-auto" />
          <button type="button" className={btn} disabled={searchDraft === null} onClick={() => setSearchDraft(null)}>DISCARD</button>
          <button type="button" className={btn} disabled={searchDraft === null} onClick={() => { void post({ action: 'search_ladder_save', order: searchDraft ?? search }).then((ok) => ok && setSearchDraft(null)); }}>SAVE</button>
        </div>
      </div>

      <ImageChainPanel />

    </div>
  );
}
