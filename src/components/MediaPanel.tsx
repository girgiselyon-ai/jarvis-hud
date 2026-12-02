import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { reportResult } from '../lib/toast';
import { ApprovalCard } from './ApprovalCard';

interface Cap { id: string; kind: string; label: string; availability: string; mock: boolean; unitUsd: number | null; unit: string; note?: string; paid: boolean; chain: string[] }
interface Prov { id: string; name: string; tier: 'free' | 'paid'; keyHelp: string; docs: string; optional: boolean; noKey: boolean; optedIn: boolean; connected: boolean; enabled: boolean; last4: string | null; state: string; dailyLimitUsd: number }
interface Job { id: string; capabilityId: string; state: string; prompt: string; payloadHash: string; estimateUsd: number | null; spentUsd: number; provider: string | null; attempts: Array<{ provider: string; result: string }>; error: string | null; createdAt: string; mock: boolean; size: number | null; mime: string | null; tokensIn: number | null; tokensOut: number | null; saved: { where: 'drive'; id: string; path: string } | { where: 'jarvis'; note: string } | null }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const call = async (url: string, body: Record<string, unknown>) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }); return { ok: r.ok, j: (await r.json().catch(() => ({}))) as any }; };
const STATE_TONE: Record<string, string> = { ready: 'var(--ok)', needs_connection: 'var(--warn)', disabled: 'var(--warn)', kill_switch: 'var(--danger)' };
const STATE_TEXT: Record<string, string> = { ready: 'READY', needs_connection: 'NEEDS CONNECTION', disabled: 'OFF OR KEY REFUSED', kill_switch: 'KILL SWITCH ON', opt_in_off: 'OPTION IS OFF' };
const money = (n: number | null) => (n === null ? 'billed by tokens, no fixed price' : n === 0 ? '$0' : `$${n}`);

/** Real image generation. Free chain first (Cloudflare, then Hugging Face), paid providers only with the user's own key, a fixed price and an approval of the exact request. Video is planned. */
export function MediaPanel() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [provs, setProvs] = useState<Prov[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [today, setToday] = useState<Record<string, number>>({});
  const [id, setId] = useState('free-image');
  const [prompt, setPrompt] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [pics, setPics] = useState<Record<string, { mime: string; base64: string }>>({});
  const [devices, setDevices] = useState<Array<{ id: string; name: string }>>([]);
  const [saveFor, setSaveFor] = useState('');
  const [savePath, setSavePath] = useState('');
  const [saveDevice, setSaveDevice] = useState('');
  const load = useCallback(async () => {
    const r = await call('/api/companion', { action: 'media_state' });
    if (!r.ok) return;
    setCaps(r.j.items ?? []); setProvs(r.j.providers ?? []); setJobs(r.j.jobs ?? []); setToday(r.j.today ?? {}); setDevices(r.j.devices ?? []);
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
  const toggle = async (p: Prov) => {
    setBusy(p.id); setErr('');
    const r = await call('/api/companion', { action: 'media_option', id: p.id, on: !p.optedIn });
    setBusy(''); if (!r.ok) setErr(String(r.j.error ?? 'Could not change this option.')); await load();
  };
  const connect = async (p: Prov) => {
    const secret = (keys[p.id] ?? '').trim(); if (!secret) return;
    setBusy(p.id); setErr('');
    const a = await call('/api/network', { action: 'set_credential', provider: p.id, secret });
    if (!a.ok) { setBusy(''); setErr(String(a.j.error ?? 'The key was not saved.')); return; }
    setKeys((k) => ({ ...k, [p.id]: '' }));
    await call('/api/network', { action: 'set_provider', provider: p.id, enabled: true, mode: 'real', privacyPolicyAccepted: true });
    await call('/api/network', { action: 'verify_credential', provider: p.id });
    setBusy(''); await load();
  };
  const waiting = jobs.filter((j) => j.state === 'WAITING_APPROVAL');
  const done = jobs.filter((j) => j.state !== 'WAITING_APPROVAL');
  const freeToday = ['cloudflare', 'huggingface'].map((k) => `${k} ${today[k] ?? 0}`).join(' . ');
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">MEDIA . IMAGES</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">made today: {freeToday} . pollinations {today.pollinations ?? 0}</span>
      </div>

      <div className="flex flex-col gap-2" aria-label="Providers">
        <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">PROVIDERS</div>
        {provs.map((p) => (
          <div key={p.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-[11px] flex flex-col gap-1.5">
            <div className="flex flex-wrap justify-between gap-2"><b className="text-[var(--text-main)]">{p.name} . {p.tier.toUpperCase()}</b><span style={{ color: STATE_TONE[p.state] }}>{STATE_TEXT[p.state] ?? p.state}{p.last4 ? ` . key ...${p.last4}` : ''}</span></div>
            <div className="text-[10px] text-[var(--text-dim)]">{p.keyHelp}</div>
            {p.optional && <div className="flex flex-wrap items-center gap-2"><button type="button" role="switch" aria-checked={p.optedIn} className={`${btn} ${p.optedIn ? 'active' : ''}`} disabled={busy === p.id} onClick={() => void toggle(p)}>{p.optedIn ? 'USE AS FALLBACK: ON' : 'USE AS FALLBACK: OFF'}</button><span className="text-[10px] text-[var(--text-dim)]">{p.optedIn ? 'Tried only when the providers before it say their free quota is used.' : 'Never used until you switch it on.'}</span></div>}
            {p.noKey ? null : p.tier === 'free'
              ? <div className="flex flex-wrap gap-2"><input type="password" autoComplete="off" aria-label={`${p.name} key`} className={`${field} flex-1 min-w-[180px]`} placeholder={p.connected ? 'replace key' : 'paste key (stays on the server, never shown again)'} value={keys[p.id] ?? ''} onChange={(e) => setKeys((k) => ({ ...k, [p.id]: e.target.value }))} />
                  <button type="button" className={btn} disabled={busy === p.id || !(keys[p.id] ?? '').trim()} onClick={() => void connect(p)}>{busy === p.id ? 'CHECKING...' : p.connected ? 'REPLACE KEY' : 'CONNECT'}</button></div>
              : <div className="text-[10px] text-[var(--text-dim)]">Key and daily limit live in SETTINGS &gt; PROVIDERS ({p.id}). Daily limit now ${p.dailyLimitUsd}: an image with a fixed price must fit it. Token-billed images (OpenAI) run on your approval and show their real tokens and cost after.</div>}
          </div>
        ))}
        <div className="border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2 font-mono-tech text-[11px] flex justify-between gap-2"><b className="text-[var(--text-main)]">Video</b><span style={{ color: '#8aa' }}>PLANNED . not available yet</span></div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">NEW IMAGE</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {imageCaps.map((c) => (
            <button key={c.id} type="button" aria-pressed={id === c.id} onClick={() => { setId(c.id); setErr(''); }}
              className={`text-left border rounded-lg p-2 font-mono-tech text-[11px] ${id === c.id ? 'border-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)]'}`}>
              <div className="flex justify-between gap-2"><b className="text-[var(--text-main)]">{c.label}</b><span style={{ color: c.availability === 'AVAILABLE' ? 'var(--ok)' : 'var(--warn)' }}>{c.availability.replace(/_/g, ' ')}</span></div>
              <div className="text-[var(--text-dim)]">{c.mock ? 'mock test pattern . $0' : c.paid ? `PAID . ${c.unitUsd === null ? 'no fixed price' : `$${c.unitUsd} per ${c.unit}`}` : 'FREE . $0 per image'}</div>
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
            <ApprovalCard key={j.id} kind="MEDIA" title={`"${j.prompt.slice(0, 60)}"`} detail={`${j.capabilityId}${j.mock ? ' (mock)' : ''} . cost ${money(j.estimateUsd)}. Exactly this prompt and nothing else. After it runs the image is saved to Drive (folder MEDIA) automatically.`} hash={j.payloadHash} busy={busy === j.id} onApprove={() => void decide(j, true)} onReject={() => void decide(j, false)} />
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
              <div className="text-[10px] text-[var(--text-dim)]">{j.provider ?? 'no provider used'} . charged {money(j.spentUsd)}{j.mock ? ' . MOCK pattern, not AI output' : ''}{j.size ? ` . ${j.size.toLocaleString('en-US')} bytes` : ''}</div>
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
