import { reportResult } from '../lib/toast';
import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { openViewer } from './Viewer';
import { continueAfterBrowser, continueAfterDecision } from '../lib/jarvis';
import { SectionBar } from './TabFrame';
import { ApprovalCard } from './ApprovalCard';

interface Dev { id: string; name: string; lastSeen: string | null; revoked: boolean; cloud?: boolean; allow: string[] | null }
interface Cmd { id: string; deviceId: string; type: string; args: Record<string, any>; status: string; source: string; hash: string; hasImage: boolean; approvedUntil: string | null; result: string | null }
interface WL { risk: 'low' | 'read' | 'high'; desc: string }
const FIELDS: Record<string, Array<{ k: string; ph: string; area?: boolean }>> = {
  notify: [{ k: 'text', ph: 'text (max 120)' }],
  open_url: [{ k: 'url', ph: 'https://...' }],
  browser_read: [{ k: 'url', ph: 'https://... (public page)' }],
  browser_shot: [{ k: 'url', ph: 'https://... (public page)' }],
  run_command: [{ k: 'command', ph: 'full command', area: true }, { k: 'cwd', ph: 'folder (optional, absolute)' }],
  file_read: [{ k: 'path', ph: 'absolute path' }],
  file_list: [{ k: 'path', ph: 'absolute folder' }],
  file_delete: [{ k: 'path', ph: 'absolute path' }],
  file_write: [{ k: 'path', ph: 'absolute path' }, { k: 'content', ph: 'file content', area: true }],
  open_app: [{ k: 'app', ph: 'app name' }],
  input_type: [{ k: 'text', ph: 'text to type' }],
  input_key: [{ k: 'key', ph: 'enter, tab, ctrl+c ...' }],
  mouse_click: [{ k: 'x', ph: 'x px' }, { k: 'y', ph: 'y px' }],
  clipboard_set: [{ k: 'text', ph: 'clipboard text', area: true }],
};
const RISK_CLASS = { low: 'text-[var(--primary)]', read: 'text-[var(--accent)]', high: 'text-[var(--danger)] font-bold' } as const;

function Shot({ id, onSave }: { id: string; onSave: () => void }) {
  const [img, setImg] = useState('');
  useEffect(() => {
    void fetch(`/api/companion?image=${encodeURIComponent(id)}`, { headers: authHeaders() }).then((r) => r.json()).then((j) => setImg(j.image ?? ''));
  }, [id]);
  return img ? (
    <div className="flex flex-col gap-1">
      <img alt="device screenshot (private, shown to you only)" src={`data:${img.startsWith('iVBOR') ? 'image/png' : 'image/jpeg'};base64,${img}`} className="max-w-full max-h-64 rounded border border-[rgba(var(--primary-rgb),0.3)] cursor-zoom-in" onClick={() => openViewer({ kind: 'image', name: 'device screenshot', mime: img.startsWith('iVBOR') ? 'image/png' : 'image/jpeg', data: img })} />
      <span className="flex gap-1.5"><button className={btn} onClick={() => openViewer({ kind: 'image', name: 'device screenshot', mime: img.startsWith('iVBOR') ? 'image/png' : 'image/jpeg', data: img })}>VIEW</button><button className={btn} onClick={onSave}>SAVE TO FILES</button></span>
    </div>
  ) : <span className="text-[var(--text-dim)]">loading image...</span>;
}

const input = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-mono-tech text-[10px] tracking-widest disabled:opacity-40';

export function CompanionPanel() {
  const [devices, setDevices] = useState<Dev[]>([]);
  const [cmds, setCmds] = useState<Cmd[]>([]);
  const [types, setTypes] = useState<Record<string, WL>>({});
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const [sec, setSec] = useState<'devices' | 'queue' | 'new'>('devices');
  const [f, setF] = useState<{ deviceId: string; type: string; v: Record<string, string> }>({ deviceId: '', type: 'ping', v: {} });
  const [allowOpen, setAllowOpen] = useState<string | null>(null);
  const [allowPick, setAllowPick] = useState<Record<string, string[]>>({});

  const apply = (j: any) => {
    setDevices(j.devices ?? []);
    setCmds(j.commands ?? []);
    setTypes(j.whitelist ?? {});
  };
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error ?? 'refused'); reportResult(`NOT done: ${String(j.error ?? 'refused').slice(0, 80)}`, false); return null; }
    setErr('');
    if (j.devices) apply(j);
    return j;
  };
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/companion', { headers: authHeaders() });
      if (!r.ok) throw new Error();
      apply(await r.json());
    } catch { setErr('companion link unavailable'); }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((Date.parse(code.expiresAt) - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setCode(null);
    }, 1000);
    return () => clearInterval(t);
  }, [code]);

  const active = devices.filter((d) => !d.revoked);
  const dev = f.deviceId || active[0]?.id || '';
  const realActive = active.filter((d) => !d.cloud);
  const queue = async () => {
    const args: Record<string, unknown> = { ...f.v };
    if (f.type === 'mouse_click') { args.x = Number(f.v.x); args.y = Number(f.v.y); }
    await post({ action: 'queue', deviceId: dev, type: f.type, args });
  };
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? id;
  const secs = (c: Cmd) => (c.approvedUntil ? Math.max(0, Math.round((Date.parse(c.approvedUntil) - Date.now()) / 1000)) : 0);

  const waiting = cmds.filter((c) => c.status === 'pending_approval').length;
  return (
    <div className="flex flex-col gap-3">
      <SectionBar label="companion sections" cur={sec} onPick={(id) => setSec(id as typeof sec)} items={[
        { id: 'devices', label: '1 DEVICES', badge: active.length === 0 ? '!' : '' },
        { id: 'new', label: '2 NEW COMMAND' },
        { id: 'queue', label: '3 QUEUE', badge: waiting },
      ]} />
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}
      {sec === 'devices' && <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">DEVICES AND PAIRING</span>
          <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">outbound only . every action waits for your APPROVE on its exact payload . 2 min expiry</span>
        </div>
        <div className="flex items-center gap-3 flex-wrap font-mono-tech text-xs">
          <button className={btn} onClick={async () => { const j = await post({ action: 'pair_code' }); if (j) { setCode(j); setLeft(600); } }}>PAIR NEW DEVICE</button>
          {code && (
            <span>
              CODE <b className="text-[var(--primary)] tracking-[0.3em] text-sm">{code.code}</b> . expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} . single use
            </span>
          )}
        </div>
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">
          On the PC: <code>node jarvis-companion.mjs --url {typeof location !== 'undefined' ? location.origin : ''} --code CODE</code> (file is in the repo under companion/). Whitelist: {Object.keys(types).join(', ')}. Add <code>--local-confirm</code> to also confirm risky actions in the PC window.
        </div>
        <div className="flex flex-col gap-1.5">
          {realActive.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">no PC paired. The cloud browser below still works for public web pages.</div>}
          {devices.map((d) => (
            <div key={d.id} className="flex flex-col gap-1.5 font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span>{d.name} . {d.cloud ? 'ALWAYS AVAILABLE . only reads or photographs public web pages' : d.revoked ? 'REVOKED' : d.lastSeen && Date.now() - Date.parse(d.lastSeen) < 30000 ? 'ONLINE' : 'OFFLINE'}
                  {!d.cloud && !d.revoked && <span className="text-[var(--text-dim)]"> . {Array.isArray(d.allow) ? `${d.allow.length}/${Object.keys(types).length} commands on` : 'all commands on (default)'}</span>}
                </span>
                <span className="flex gap-1.5">
                  {!d.revoked && !d.cloud && <button className={btn} onClick={() => { setAllowOpen(allowOpen === d.id ? null : d.id); setAllowPick((p) => ({ ...p, [d.id]: Array.isArray(d.allow) ? d.allow : Object.keys(types) })); }}>COMMANDS</button>}
                  {!d.revoked && !d.cloud && <button className={btn} onClick={() => { if (window.confirm('Revoke this device? It must be paired again with a new code.')) void post({ action: 'revoke', id: d.id }); }}>REVOKE</button>}
                </span>
              </div>
              {allowOpen === d.id && !d.cloud && (
                <div className="flex flex-col gap-1 border-t border-[rgba(var(--primary-rgb),0.15)] pt-1.5">
                  <span className="text-[var(--text-dim)]">Which commands this device accepts. Anything switched off is refused before it ever reaches the queue (refusals are audited). Every command still waits for your APPROVE on its exact payload.</span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3">
                    {Object.keys(types).map((t) => (
                      <label key={t} className="flex gap-1.5 items-center">
                        <input type="checkbox" checked={(allowPick[d.id] ?? []).includes(t)} onChange={(e) => setAllowPick((p) => ({ ...p, [d.id]: e.target.checked ? [...(p[d.id] ?? []), t] : (p[d.id] ?? []).filter((x) => x !== t) }))} />
                        <span className={RISK_CLASS[types[t]?.risk ?? 'low']}>{t}</span>
                      </label>
                    ))}
                  </div>
                  <span className="flex gap-1.5">
                    <button className={btn} onClick={() => void post({ action: 'device_allow', id: d.id, types: allowPick[d.id] ?? [] }).then((j) => { if (j) { reportResult(`Command whitelist saved for ${d.name} (audited).`); setAllowOpen(null); } })}>SAVE WHITELIST</button>
                    <button className={btn} onClick={() => void post({ action: 'device_allow', id: d.id, types: null }).then((j) => { if (j) { reportResult(`${d.name} back to all commands (audited).`); setAllowOpen(null); } })}>RESET TO ALL</button>
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>}

      {sec === 'new' && <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="panel-header pb-2"><span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">NEW COMMAND</span></div>
        {realActive.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--alert)]">No paired PC. Only the cloud browser is available (browser_read, browser_shot). Pair a PC in 1 DEVICES for everything else.</div>}
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Pick the device and the command, fill the fields, press REQUEST. Nothing runs yet: it goes to 3 QUEUE and waits for your APPROVE on the exact payload.</div>
        <div className="flex gap-2 flex-wrap items-center">
          <select className={input} value={dev} onChange={(e) => setF({ ...f, deviceId: e.target.value })}>
            {active.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className={input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, v: {} })}>
            {Object.keys(types).filter((t) => { const dd = devices.find((x) => x.id === dev); return !dd || dd.cloud ? true : !Array.isArray(dd.allow) || dd.allow.includes(t); }).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          {(FIELDS[f.type] ?? []).map((fd) => fd.area
            ? <textarea key={fd.k} className={input + ' w-full min-h-[60px]'} placeholder={fd.ph} value={f.v[fd.k] ?? ''} onChange={(e) => setF({ ...f, v: { ...f.v, [fd.k]: e.target.value } })} />
            : <input key={fd.k} className={input} placeholder={fd.ph} value={f.v[fd.k] ?? ''} onChange={(e) => setF({ ...f, v: { ...f.v, [fd.k]: e.target.value } })} />)}
          <button className={btn} disabled={!dev} onClick={() => { void queue().then(() => setSec('queue')); }}>REQUEST</button>
        </div>
        {types[f.type] && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">{f.type}: {types[f.type].desc} . risk {types[f.type].risk}</div>}
      </div>}
      {sec === 'queue' && <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="panel-header pb-2"><span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">QUEUE . {waiting} WAITING FOR YOU</span></div>
        <div className="flex flex-col gap-1.5">
          {cmds.length === 0 && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">no commands yet</div>}
          {cmds.map((c) => c.status === 'pending_approval' ? (
            <ApprovalCard key={c.id} kind="DEVICE" title={`${c.type} -> ${name(c.deviceId)}`} detail={`proposed by ${c.source === 'model' ? 'JARVIS (model)' : 'you'}`} risk={types[c.type]?.risk ?? 'low'} hash={c.hash}
              approveLabel="APPROVE EXACTLY THIS"
              onApprove={() => void post({ action: 'approve', id: c.id, hash: c.hash }).then((j) => { if (j) { reportResult(`Approved and sent to the device: ${c.type}`); if (c.type === 'browser_read') void continueAfterBrowser(c.id); else continueAfterDecision(`the "${c.type}" command you asked about`); } })}
              onReject={() => void post({ action: 'reject', id: c.id }).then((j) => { if (j) continueAfterDecision(`the "${c.type}" command you asked about`, false); })}>
              <pre className="whitespace-pre-wrap break-all bg-black/40 rounded p-1.5 max-h-48 overflow-auto text-[var(--text-main)]">{Object.entries(c.args ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n') || '(no arguments)'}</pre>
            </ApprovalCard>
          ) : (
            <div key={c.id} className="flex flex-col gap-1 font-mono-tech text-[11px] border border-[rgba(var(--primary-rgb),0.15)] rounded-lg px-2 py-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span>
                  <b className={RISK_CLASS[types[c.type]?.risk ?? 'low']}>{c.type}</b> {'->'} {name(c.deviceId)} . proposed by {c.source === 'model' ? 'JARVIS (model)' : 'you'} . <b>{c.status.toUpperCase()}</b>
                  {c.status === 'approved' ? ` (${secs(c)}s left)` : ''}
                </span>
                {c.status === 'pending_approval' && (
                  <span className="flex gap-1.5">
                    <button className={btn} onClick={() => void post({ action: 'approve', id: c.id, hash: c.hash }).then((j) => { if (j) { reportResult(`Approved and sent to the device: ${c.type}`); if (c.type === 'browser_read') void continueAfterBrowser(c.id); else continueAfterDecision(`the "${c.type}" command you asked about`); } })}>APPROVE EXACTLY THIS</button>
                    <button className={btn} onClick={() => void post({ action: 'reject', id: c.id }).then((j) => { if (j) continueAfterDecision(`the "${c.type}" command you asked about`, false); })}>REJECT</button>
                  </span>
                )}
              </div>
              <pre className="whitespace-pre-wrap break-all bg-black/40 rounded p-1.5 max-h-48 overflow-auto text-[var(--text-main)]">{Object.entries(c.args ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n') || '(no arguments)'}</pre>
              <span className="text-[var(--text-dim)]">payload hash {c.hash.slice(0, 16)} . exactly this runs and nothing else{types[c.type]?.risk === 'high' ? ' . HIGH RISK: read all of it before approving' : ''}</span>
              {c.result && c.status === 'done' && !c.hasImage && <span className="flex gap-1.5"><button className={btn} onClick={() => openViewer({ kind: 'text', name: `${c.type} output`, data: c.result ?? '' })}>VIEW</button><button className={btn} onClick={() => void post({ action: 'artifact_save', fromCommand: c.id })}>SAVE TO FILES</button></span>}
              {c.result && <pre className="whitespace-pre-wrap break-all bg-black/30 rounded p-1.5 max-h-40 overflow-auto text-[var(--text-dim)]">{'device output (untrusted data): '}{c.result}</pre>}
              {c.hasImage && <Shot id={c.id} onSave={() => void post({ action: 'artifact_save', fromCommand: c.id })} />}
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
}
