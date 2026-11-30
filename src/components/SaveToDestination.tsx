import { useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Plan { jobId: string; destination: string; where: string; finalName: string; renamedBecauseTaken: boolean; otherCopies: string; planHash: string }
interface Result { state?: string; message?: string; finalName?: string; receipt?: string | null; sha256?: string; error?: string }
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2.5 py-1.5 font-mono-tech text-xs text-[var(--text-main)] outline-none';

/**
 * Step 3: the save step. Shows the actual destination, path, final name and that no other copy is made,
 * waits for the user to approve that exact plan, then reports SAVED only when the server read the bytes back.
 * Destinations are MOCK in this build: nothing is written to a real Google Drive or a real computer.
 */
export function SaveToDestination({ name, base64 }: { name: string; base64: string }) {
  const [kind, setKind] = useState<'device' | 'drive'>('device');
  const [folder, setFolder] = useState('/Documents/JARVIS');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const target = () => (kind === 'drive' ? { kind, folderId: folder } : { kind, directory: folder });
  const post = async (body: unknown) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    return { ok: r.ok, j: (await r.json().catch(() => ({}))) as any };
  };
  const reset = () => { setPlan(null); setRes(null); setErr(''); };
  const doPlan = async () => {
    setBusy(true); reset();
    try {
      const { ok, j } = await post({ action: 'save_plan', name, base64, target: target() });
      if (!ok || !j.ok) { setErr(String(j.error ?? 'Could not plan the save.')); return; }
      setPlan(j.plan as Plan);
    } catch { setErr('The server did not answer. Nothing was saved.'); } finally { setBusy(false); }
  };
  const doSave = async () => {
    if (!plan) return;
    setBusy(true); setErr('');
    try {
      const { j } = await post({ action: 'save_run', name, base64, target: target(), approvedHash: plan.planHash });
      setRes(j as Result);
    } catch { setErr('The server did not answer. Nothing was saved.'); } finally { setBusy(false); }
  };
  const state = res?.state;

  return (
    <div className="border border-[rgba(var(--primary-rgb),0.3)] rounded-lg p-2.5 flex flex-col gap-2" aria-label="Save to destination">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">SAVE TO . . .</span>
        <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK DESTINATIONS . NOTHING GOES TO A REAL DRIVE OR COMPUTER YET</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => { setKind('device'); setFolder('/Documents/JARVIS'); reset(); }} className={`hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest ${kind === 'device' ? 'active' : ''}`}>TEST DEVICE (MOCK)</button>
        <button type="button" onClick={() => { setKind('drive'); setFolder('JARVIS'); reset(); }} className={`hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest ${kind === 'drive' ? 'active' : ''}`}>GOOGLE DRIVE (NOT CONNECTED)</button>
      </div>
      <label className="flex flex-col gap-1 font-mono-tech text-[11px] text-[var(--text-dim)]">{kind === 'drive' ? 'DRIVE FOLDER' : 'FOLDER ON THE DEVICE'}
        <input aria-label="Destination folder" className={field} value={folder} maxLength={120} onChange={(e) => { setFolder(e.target.value); reset(); }} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={busy || !folder.trim()} onClick={() => void doPlan()}>{busy && !plan ? 'PLANNING...' : 'PLAN SAVE'}</button>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Planning writes nothing.</span>
      </div>
      {err && <p role="alert" className="font-mono-tech text-[11px] text-[var(--alert)]">NOT SAVED . {err}</p>}
      {plan && (
        <div className="border border-[rgba(var(--primary-rgb),0.25)] rounded p-2 flex flex-col gap-1 bg-black/30" aria-label="Save plan">
          <div className="font-mono-tech text-[11px] text-[var(--text-main)]">DESTINATION <b>{plan.destination}</b></div>
          <div className="font-mono-tech text-[11px] text-[var(--text-main)]">PATH <b>{plan.where}</b></div>
          <div className="font-mono-tech text-[11px] text-[var(--text-main)]">FINAL NAME <b>{plan.finalName}</b>{plan.renamedBecauseTaken ? ' . renamed because a file with that name is already there' : ''}</div>
          <div className="font-mono-tech text-[11px] text-[var(--text-main)]">OTHER COPIES <b>NONE</b> . it is not also kept in Drive or the browser</div>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)] break-all">plan {plan.planHash.slice(0, 16)}</div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" className={btn} disabled={busy} onClick={() => void doSave()}>{busy ? 'SAVING...' : 'APPROVE THIS EXACT SAVE'}</button>
            <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Nothing is written until you press this.</span>
          </div>
        </div>
      )}
      {state && (
        <div className="font-mono-tech text-[11px] flex flex-col gap-1" aria-label="Save result">
          <span className={state === 'SAVED' ? 'text-[var(--primary)]' : 'text-[var(--alert)]'}><b>{state}</b> . {res?.message}</span>
          {state === 'SAVED' && <span className="text-[var(--text-dim)] break-all">receipt {res?.receipt} . read back and checked</span>}
          {state !== 'SAVED' && <span className="text-[var(--alert)]">The file exists only as the generated preview above. Nothing was saved anywhere else.</span>}
        </div>
      )}
    </div>
  );
}
