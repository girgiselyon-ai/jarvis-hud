import { useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Cap { id: string; kind: 'image' | 'audio' | 'video'; label: string; availability: string; mock: boolean; unitUsd: number | null; unit: string; note?: string; source: string }
interface Result { id: string; state: string; kind: string; estimateUsd: number | null; spentUsd: number; error: string | null; mock: boolean; result: { mime: string; size: number; sha256: string; base64: string } | null }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const post = async (body: Record<string, unknown>) => { const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }); return { ok: r.ok, j: (await r.json().catch(() => ({}))) as any }; };
const tone = (a: string) => (a === 'AVAILABLE' ? 'var(--ok)' : a === 'PLANNED' ? '#8aa' : 'var(--warn)');

/** Image, audio and video jobs. Only the MOCK provider can run. Real providers show their real state and cannot be used yet. */
export function MediaMock() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [id, setId] = useState('mock-image');
  const [prompt, setPrompt] = useState('A red circle on a blue background');
  const [seconds, setSeconds] = useState(2);
  const [quote, setQuote] = useState<{ payloadHash: string; estimateUsd: number | null; mock: boolean } | null>(null);
  const [ceiling, setCeiling] = useState(0);
  const [out, setOut] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void post({ action: 'media_catalog' }).then((r) => r.ok && setCaps(r.j.items ?? [])); }, []);
  const cap = caps.find((c) => c.id === id);
  const params = () => ({ prompt, ...(cap?.kind === 'image' ? { width: 256, height: 256 } : { seconds }) });
  const ask = async () => { setErr(''); setOut(null); setQuote(null); const r = await post({ action: 'media_quote', capabilityId: id, params: params() }); if (!r.ok) setErr(String(r.j.error ?? 'Could not price this.')); else setQuote(r.j); };
  const run = async () => {
    if (!quote) return; setBusy(true); setErr('');
    const r = await post({ action: 'media_run', capabilityId: id, params: params(), approvedHash: quote.payloadHash, ceilingUsd: ceiling });
    setBusy(false); if (!r.ok) { setErr(String(r.j.error ?? 'Refused.')); return; } setOut(r.j.job);
  };
  const src = out?.result ? `data:${out.result.mime};base64,${out.result.base64}` : '';
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">MEDIA . IMAGE . AUDIO . VIDEO</span>
        <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded border border-[var(--alert)] text-[var(--alert)]">MOCK ONLY . NO PROVIDER CONNECTED . NO COST</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {caps.map((c) => (
          <button key={c.id} type="button" onClick={() => { setId(c.id); setQuote(null); setOut(null); setErr(''); }} aria-pressed={id === c.id}
            className={`text-left border rounded-lg p-2 font-mono-tech text-[11px] ${id === c.id ? 'border-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)]'}`}>
            <div className="flex justify-between gap-2"><b className="text-[var(--text-main)]">{c.label}</b><span style={{ color: tone(c.availability) }}>{c.availability.replace(/_/g, ' ')}</span></div>
            <div className="text-[var(--text-dim)]">{c.kind}{c.unitUsd !== null ? ` . $${c.unitUsd} per ${c.unit}` : ' . no fixed price'}</div>
            {c.note && <div className="text-[10px] text-[var(--text-dim)]">{c.note}</div>}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">PROMPT
        <textarea aria-label="Prompt" dir="auto" className={`${field} min-h-[70px]`} value={prompt} maxLength={2000} onChange={(e) => { setPrompt(e.target.value); setQuote(null); }} />
      </label>
      {cap && cap.kind !== 'image' && <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">SECONDS (1 to 60)
        <input type="number" min={1} max={60} className={field} value={seconds} onChange={(e) => { setSeconds(Number(e.target.value)); setQuote(null); }} /></label>}
      <div className="flex flex-wrap items-center gap-2"><button type="button" className={btn} disabled={!cap || !prompt.trim()} onClick={() => void ask()}>1 . SHOW PRICE</button></div>
      {err && <p role="alert" className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</p>}
      {quote && (
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 flex flex-col gap-2 font-mono-tech text-[11px]">
          <div>ESTIMATE: <b>{quote.estimateUsd === null ? 'unknown (no fixed price)' : `$${quote.estimateUsd}`}</b>{quote.mock ? ' . mock, always $0' : ''}</div>
          <div className="text-[10px] text-[var(--text-dim)] break-all">request {quote.payloadHash.slice(0, 16)}... (approval is tied to exactly this request)</div>
          <label className="flex items-center gap-2">MAX YOU APPROVE (USD)<input type="number" min={0} step={0.01} className={`${field} w-24`} value={ceiling} onChange={(e) => setCeiling(Number(e.target.value))} /></label>
          <div><button type="button" className={btn} disabled={busy} onClick={() => void run()}>{busy ? 'RUNNING...' : '2 . APPROVE THIS REQUEST AND RUN'}</button></div>
        </div>
      )}
      {out && (
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 flex flex-col gap-2 font-mono-tech text-[11px]" aria-label="Job result">
          <div className="flex flex-wrap justify-between gap-2"><span>JOB {out.id.slice(0, 8)} . <b style={{ color: out.state === 'SUCCEEDED' ? 'var(--ok)' : 'var(--danger)' }}>{out.state}</b></span><span>charged ${out.spentUsd}</span></div>
          {out.error && <div className="text-[var(--alert)]">{out.error}</div>}
          {out.result && out.result.mime.startsWith('image/') && <img alt="Mock test pattern" src={src} width={160} height={160} className="rounded border border-[rgba(var(--primary-rgb),0.2)]" />}
          {out.result && out.result.mime.startsWith('audio/') && <audio controls src={src} />}
          {out.result && <div className="text-[10px] text-[var(--text-dim)] break-all">{out.result.mime} . {out.result.size.toLocaleString('en-US')} bytes . sha256 {out.result.sha256}<br />MOCK RESULT: a test pattern, not AI output. Not saved anywhere.</div>}
        </div>
      )}
    </div>
  );
}
