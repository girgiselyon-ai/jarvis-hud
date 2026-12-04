import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { reportResult } from '../lib/toast';
import { ApprovalCard } from './ApprovalCard';

interface Cap { id: string; kind: string; label: string; availability: string; unitUsd: number | null; unit: string; note?: string; paid: boolean; chain: string[] }
interface Job { id: string; capabilityId: string; state: string; prompt: string; payloadHash: string; chainSnapshot: Array<{ id: string; name: string; price: string }> | null; estimateUsd: number | null; spentUsd: number; provider: string | null; attempts: Array<{ provider: string; result: string }>; error: string | null; createdAt: string; size: number | null; mime: string | null; tokensIn: number | null; tokensOut: number | null; saved: { where: 'drive'; id: string; path: string } | { where: 'jarvis'; note: string } | null }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const call = async (url: string, body: Record<string, unknown>) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }); return { ok: r.ok, j: (await r.json().catch(() => ({}))) as any }; };
const money = (n: number | null) => (n === null ? 'billed by tokens, no fixed price' : n === 0 ? '$0' : `$${n}`);

/** Real image generation. Free chain first (Cloudflare, then Hugging Face), paid providers only with the user's own key, a fixed price and an approval of the exact request. Video is planned. */
export function MediaPanel() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [today, setToday] = useState<Record<string, number>>({});
  const [id, setId] = useState('free-image');
  const [prompt, setPrompt] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [pics, setPics] = useState<Record<string, { mime: string; base64: string }>>({});
  const [devices, setDevices] = useState<Array<{ id: string; name: string }>>([]);
  const [saveFor, setSaveFor] = useState('');
  const [savePath, setSavePath] = useState('');
  const [saveDevice, setSaveDevice] = useState('');
  const load = useCallback(async () => {
    const r = await call('/api/companion', { action: 'media_state' });
    if (!r.ok) return;
    setCaps(r.j.items ?? []); setJobs(r.j.jobs ?? []); setToday(r.j.today ?? {}); setDevices(r.j.devices ?? []);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 20000); const f = () => void load(); window.addEventListener('jarvis:inbox-refresh', f); return () => { clearInterval(t); window.removeEventListener('jarvis:inbox-refresh', f); }; }, [load]);
  useEffect(() => {
    for (const j of jobs.filter((x) => x.state === 'SUCCEEDED').slice(0, 6)) {
      if (pics[j.id]) continue;
      void call('/api/companion', { action: 'media_result', id: j.id }).then((r) => { if (r.ok) setPics((p) => ({ ...p, [j.id]: { mime: r.j.mime, base64: r.j.base64 } })); });
    }
  }, [jobs, pics]);

  const cap = caps.find((c) => c.id === id);
  const imageCaps = caps.filter((c) => c.kind === 'image');
  const request = async () => {
    setErr(''); setBusy('request');
    const r = await call('/api/companion', { action: 'media_propose', capabilityId: id, prompt });
    setBusy('');
    if (!r.ok) { setErr(String(r.j.error ?? 'Could not create this request.')); return; }
    setPrompt(''); window.dispatchEvent(new Event('jarvis:inbox-refresh')); await load();
  };
  const decide = async (j: Job, approve: boolean) => {
    setBusy(j.id);
    const r = await call('/api/companion', { action: 'media_decide', id: j.id, approve, hash: j.payloadHash });
    setBusy('');
    if (!r.ok) reportResult(`NOT done: image request (${String(r.j.error ?? 'refused').slice(0, 90)})`, false);
    else if (!approve) reportResult('Rejected, nothing was sent: image request');
    else if (r.j.job?.state === 'SUCCEEDED') reportResult(`Done: image made by ${r.j.job.provider}, cost ${money(r.j.job.spentUsd)}`);
    else reportResult(`NOT done: image request (${String(r.j.job?.error ?? r.j.job?.state ?? 'failed').slice(0, 110)})`, false);
    window.dispatchEvent(new Event('jarvis:inbox-refresh')); await load();
  };
  const saveToDevice = async (j: Job) => {
    setBusy(j.id);
    const r = await call('/api/companion', { action: 'media_save_device', jobId: j.id, deviceId: saveDevice || devices[0]?.id || '', path: savePath });
    setBusy('');
    if (!r.ok) { reportResult(`NOT queued: save to device (${String(r.j.error ?? 'refused').slice(0, 110)})`, false); return; }
    reportResult('Queued, nothing ran yet: approve the exact path in WAITING FOR YOU');
    setSaveFor(''); setSavePath('');
    window.dispatchEvent(new Event('jarvis:inbox-refresh'));
  };
  const waiting = jobs.filter((j) => j.state === 'WAITING_APPROVAL');
  const done = jobs.filter((j) => j.state !== 'WAITING_APPROVAL');
  // Every provider that made something today, by its real id; no hardcoded free list.
  const madeToday = Object.entries(today).map(([k, v]) => `${k} ${v}`).join(' . ') || 'nothing yet';
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">MEDIA . IMAGES</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">made today: {madeToday}</span>
      </div>

      <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Provider keys, limits and the fallback chain moved to SETTINGS &gt; PROVIDERS &gt; ORDER, in the IMAGES section.</div>

      <div className="flex flex-col gap-2">
        <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">NEW IMAGE</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {imageCaps.map((c) => (
            <button key={c.id} type="button" aria-pressed={id === c.id} onClick={() => { setId(c.id); setErr(''); }}
              className={`text-left border rounded-lg p-2 font-mono-tech text-[11px] ${id === c.id ? 'border-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)]'}`}>
              <div className="flex justify-between gap-2"><b className="text-[var(--text-main)]">{c.label}</b><span style={{ color: c.availability === 'AVAILABLE' ? 'var(--ok)' : 'var(--warn)' }}>{c.availability.replace(/_/g, ' ')}</span></div>
              <div className="text-[var(--text-dim)]">{c.paid ? `PAID . ${c.unitUsd === null ? 'no fixed price' : `$${c.unitUsd} per ${c.unit}`}` : 'FREE . $0 per image'}</div>
              {c.note && <div className="text-[10px] text-[var(--text-dim)]">{c.note}</div>}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">PROMPT
          <textarea aria-label="Prompt" dir="auto" className={`${field} min-h-[70px]`} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} disabled={!cap || !prompt.trim() || busy === 'request'} onClick={() => void request()}>REQUEST IMAGE</button>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Nothing is sent to a provider until you approve the request. It also waits in WAITING FOR YOU.</span>
        </div>
        {err && <p role="alert" className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</p>}
      </div>

      {waiting.length > 0 && (
        <div className="flex flex-col gap-2" aria-label="Waiting requests">
          <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">WAITING FOR YOUR APPROVAL ({waiting.length})</div>
          {waiting.map((j) => (
            <ApprovalCard
              key={j.id}
              kind="MEDIA"
              title={`"${j.prompt.slice(0, 60)}"`}
              amount={money(j.estimateUsd)}
              amountNote={`${j.capabilityId} . estimate: only what the provider reports is charged`}
              facts={[
                ...(j.chainSnapshot?.length ? [{ label: 'CHAIN', value: j.chainSnapshot.map((x) => `${x.name} (${x.price})`).join(' > ') }] : []),
                { label: 'WHY', value: 'The first provider that answers makes the image; every failed step is shown.' },
                { label: 'YOUR DECISION', value: 'approve sending exactly this prompt to that chain, or reject it. Nothing is sent until you do.' },
              ]}
              detail="Exactly this prompt and nothing else. After it runs the image is saved to Drive (folder MEDIA) automatically."
              hash={j.payloadHash}
              busy={busy === j.id}
              onApprove={() => void decide(j, true)}
              onReject={() => void decide(j, false)}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2" aria-label="Results">
        <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">RESULTS</div>
        {done.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">No images yet.</div>}
        {done.map((j) => {
          const pic = pics[j.id];
          return (
            <div key={j.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-[11px] flex flex-col gap-1.5">
              <div className="flex flex-wrap justify-between gap-2"><span>{j.prompt.slice(0, 70)}</span><b style={{ color: j.state === 'SUCCEEDED' ? 'var(--ok)' : j.state === 'CANCELLED' ? '#8aa' : 'var(--danger)' }}>{j.state}</b></div>
              <div className="text-[10px] text-[var(--text-dim)]">{j.provider ?? 'no provider used'} . charged {money(j.spentUsd)}{j.size ? ` . ${j.size.toLocaleString('en-US')} bytes` : ''}</div>
              {j.tokensIn != null && <div className="text-[10px] text-[var(--text-dim)]">tokens in {j.tokensIn.toLocaleString('en-US')} . out {(j.tokensOut ?? 0).toLocaleString('en-US')} (as the provider reported)</div>}
              {j.saved && <div className="text-[10px]" style={{ color: j.saved.where === 'drive' ? 'var(--ok)' : 'var(--warn)' }}>{j.saved.where === 'drive' ? `SAVED to Drive: ${j.saved.path}` : j.saved.note}</div>}
              {j.attempts.length > 1 && <div className="text-[10px] text-[var(--text-dim)]">{j.attempts.map((a) => `${a.provider}: ${a.result.slice(0, 60)}`).join('  >  ')}</div>}
              {j.error && <div className="text-[var(--alert)]">{j.error}</div>}
              {pic && <img alt={`Generated: ${j.prompt.slice(0, 60)}`} src={`data:${pic.mime};base64,${pic.base64}`} className="rounded border border-[rgba(var(--primary-rgb),0.2)] max-w-[320px] w-full" />}
              {pic && <div className="flex flex-wrap gap-2 items-center">
                <a className={`${btn} w-fit`} download={`jarvis-${j.id.slice(0, 8)}.${pic.mime === 'image/png' ? 'png' : pic.mime === 'image/webp' ? 'webp' : 'jpg'}`} href={`data:${pic.mime};base64,${pic.base64}`}>DOWNLOAD</a>
                {devices.length > 0 && j.state === 'SUCCEEDED' && <button type="button" className={btn} onClick={() => { setSaveFor(saveFor === j.id ? '' : j.id); setSavePath(''); setSaveDevice(devices[0]?.id ?? ''); }}>SAVE TO DEVICE</button>}
              </div>}
              {saveFor === j.id && (
                <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2 flex flex-col gap-1.5">
                  <div className="text-[10px] text-[var(--warn)]">High risk: this writes the image file to your own PC at exactly the path you type (a file already there is replaced). It lands in WAITING FOR YOU first and runs only after you approve the exact path. Deleting a file always needs its own approval.</div>
                  {devices.length > 1 && (
                    <select className={field} value={saveDevice} onChange={(e) => setSaveDevice(e.target.value)} aria-label="Device">
                      {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  )}
                  <input className={field} value={savePath} onChange={(e) => setSavePath(e.target.value)} placeholder={`absolute path ending in .${j.mime === 'image/png' ? 'png' : j.mime === 'image/webp' ? 'webp' : 'jpg'}, e.g. /Users/you/Pictures/jarvis-${j.id.slice(0, 8)}.${j.mime === 'image/png' ? 'png' : j.mime === 'image/webp' ? 'webp' : 'jpg'}`} aria-label="Absolute path on the device" />
                  <div className="flex gap-2">
                    <button type="button" className={btn} disabled={busy === j.id || !savePath.trim()} onClick={() => void saveToDevice(j)}>QUEUE FOR APPROVAL</button>
                    <button type="button" className={btn} onClick={() => setSaveFor('')}>CANCEL</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
