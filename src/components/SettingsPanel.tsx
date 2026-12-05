import GwWatch from './GwWatch';
import { gwSummary, planGwSave } from '../lib/gw-plan';
import { COPY } from '../lib/copy';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyImport,
  exportWorkspace,
  fetchHealth,
  getAutoTitle,
  authHeaders,
  getCaptureMode,
  getIdleMinutes,
  getOpMode,
  lockNow,
  previewImport,
  setAutoTitle,
  setIdleMinutes,
  useProjects,
  type HealthReport,
  type ImportCounts,
} from '../lib/projects';
import { savedWake, setWake, useWake, wakeSupported } from '../lib/wake';
import { SectionBar } from './TabFrame';
import { changePasscode } from '../lib/setup';
import { LadderPanel } from './LadderPanel';

const btn = 'px-3 py-1 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)]';
const inp = 'w-full bg-black/40 border border-[rgba(var(--primary-rgb),0.4)] rounded-lg px-3 py-2 font-mono-tech text-xs text-[var(--text-main)] outline-none';

interface BackupSet { stamp: string; complete: boolean; files: Array<{ name: string }> }
interface RestorePlanRow { part: string; collection: string; docs: number; sample: string[] }
interface RestoreProposal { id: string; hash: string; plan: RestorePlanRow[]; stamp: string }

interface GwActionRow { id: string; type: string; desc: string; risk: string; args: Record<string, any>; labels: Record<string, any>; hash: string; status: string; source: string; createdAt: string; result: string | null; data: any }
/** Gmail/Calendar proposals: nothing runs until the user approves the exact payload shown here. */
function GwApprovals() {
  const [rows, setRows] = useState<GwActionRow[] | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?gwactions=1', { headers: authHeaders() });
      if (r.ok) { const j = await r.json(); setRows(j.actions ?? []); }
    } catch { /* keep last known */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (x: GwActionRow, approve: boolean) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'gw_decide', id: x.id, approve, hash: x.hash }) });
    const j = await r.json().catch(() => ({}));
    setNote(r.ok ? (approve ? `Done: ${j.result ?? 'ran'}` : 'Rejected. Nothing ran.') : `Failed: ${j.error ?? 'error'}`);
    await load();
  };
  const label = (x: GwActionRow): string => {
    if (x.labels?.message) return `"${x.labels.message.subject}" from ${x.labels.message.from} (${x.labels.message.date})`;
    if (x.labels?.video) return `PUBLISH to everyone: "${x.labels.video.title}" (now ${x.labels.video.privacy}), video id ${x.args?.videoId}`;
    if (x.labels?.event) return `"${x.labels.event.summary}" (${x.labels.event.start})`;
    if (x.labels?.send) return `to ${(x.labels.send.to ?? []).join(', ')}, subject "${x.labels.send.subject}", ${x.labels.send.bodyChars} chars, body sha256 ${x.labels.send.bodySha256}`;
    if (x.type === 'gmail_list') return x.args?.query ? `search "${x.args.query}", up to ${x.args.max}` : `inbox, up to ${x.args?.max ?? 10}`;
    if (x.type === 'cal_list') return `${x.args?.timeMin ?? ''} to ${x.args?.timeMax ?? ''}`;
    return '';
  };
  const pending = (rows ?? []).filter((x) => x.status === 'pending_approval');
  const recent = (rows ?? []).filter((x) => x.status !== 'pending_approval').slice(0, 6);
  return (
    <div className="flex flex-col gap-1 border-t border-[rgba(var(--primary-rgb),0.2)] pt-2">
      <div className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
        <span>Proposals waiting for your decision{pending.length ? <b className="text-[var(--alert)]"> {pending.length} WAITING</b> : <b className="text-[var(--text-dim)]"> none</b>}</span>
        <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)]" onClick={() => void load()}>REFRESH</button>
      </div>
      {note && <span className="font-mono-tech text-[10px] text-[var(--primary)]">{note}</span>}
      {pending.map((x) => (
        <div key={x.id} className="flex flex-col gap-1 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] px-2 py-1.5">
          <span className="font-mono-tech text-[10px] text-[var(--text-main)]">{x.desc} <b className="text-[var(--text-dim)]">({x.risk} risk, asked by {x.source === 'model' ? 'JARVIS' : 'you'})</b></span>
          <span className="font-mono-tech text-[10px] text-[var(--primary)] break-all">{label(x)}</span>
          {x.type === 'gmail_send' && <span className="font-mono-tech text-[10px] whitespace-pre-wrap break-all text-[var(--text-dim)]">{String(x.args?.body ?? '').slice(0, 500)}</span>}
          <span className="font-mono-tech text-[9px] text-[var(--text-dim)]">approving runs exactly this, hash {x.hash.slice(0, 12)}</span>
          <span className="flex gap-2">
            <button type="button" className="border border-[var(--primary)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--primary)]" onClick={() => void decide(x, true)}>APPROVE AND RUN</button>
            <button type="button" className="border border-[var(--alert)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--alert)]" onClick={() => void decide(x, false)}>REJECT</button>
          </span>
        </div>
      ))}
      {recent.length > 0 && <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Recent:</span>}
      {recent.map((x) => (
        <div key={x.id} className="font-mono-tech text-[10px] text-[var(--text-dim)]">
          <span>{x.type} . {x.status}{x.result ? ` . ${x.result}` : ''}</span>
          {x.status === 'done' && x.data && (
            <details>
              <summary className="cursor-pointer text-[var(--primary)]">result</summary>
              <pre className="whitespace-pre-wrap break-all">{String(typeof x.data === 'string' ? x.data : JSON.stringify(x.data, null, 1)).slice(0, 4000)}</pre>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

function RestoreFromBackup({ onNote }: { onNote: (s: string) => void }) {
  const [sets, setSets] = useState<BackupSet[] | null>(null);
  const [stamp, setStamp] = useState('');
  const [prop, setProp] = useState<RestoreProposal | null>(null);
  const call = async (body: Record<string, unknown>): Promise<{ ok: boolean; j: any }> => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, j };
  };
  const list = async () => {
    onNote('Listing backups...');
    const { ok, j } = await call({ action: 'restore_list' });
    if (!ok) { onNote(`List failed: ${j.error ?? 'error'}`); return; }
    setSets(j.backups ?? []);
    onNote((j.backups ?? []).length ? `${j.backups.length} backup set(s) found.` : 'No backups in JARVIS/backups yet.');
  };
  const preview = async () => {
    if (!stamp) return;
    onNote('Reading the backup and building the preview...');
    const { ok, j } = await call({ action: 'restore_propose', stamp });
    if (!ok) { onNote(`Preview failed: ${j.error ?? 'error'}`); return; }
    setProp({ id: j.id, hash: j.hash, plan: j.plan ?? [], stamp: j.stamp });
    onNote('Preview ready. Nothing changed yet.');
  };
  const decide = async (approve: boolean) => {
    if (!prop) return;
    const { ok, j } = await call({ action: 'restore_decide', id: prop.id, approve, hash: prop.hash });
    onNote(ok ? (approve ? `RESTORED: ${(j.applied ?? []).join(', ')}` : 'Restore rejected, nothing changed.') : `Restore failed: ${j.error ?? 'error'}`);
    if (ok || approve) setProp(null);
  };
  return (
    <div className="flex flex-col gap-1.5 font-mono-tech text-[11px] text-[var(--text-main)] border border-[rgba(var(--primary-rgb),0.2)] rounded-lg p-2.5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span>Restore from a Drive backup <b className="text-[var(--text-dim)]">(replaces current settings, memory, library and routines; keys and tokens are never in backups and stay as they are)</b></span>
        <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)]" onClick={() => void list()}>LIST BACKUPS</button>
      </div>
      {sets && (
        <div className="flex items-center gap-2 flex-wrap">
          {sets.length === 0 && <span className="text-[var(--text-dim)]">No backups yet. Press BACK UP NOW first.</span>}
          {sets.length > 0 && (
            <>
              <select className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1 outline-none" value={stamp} onChange={(e) => { setStamp(e.target.value); setProp(null); }}>
                <option value="">pick a backup</option>
                {sets.map((s) => <option key={s.stamp} value={s.stamp} disabled={!s.complete}>{s.stamp.replace(/(\d{8})(\d{4})/, '$1 $2')}{s.complete ? '' : ' (incomplete)'}</option>)}
              </select>
              <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)] disabled:opacity-40" disabled={!stamp} onClick={() => void preview()}>PREVIEW</button>
            </>
          )}
        </div>
      )}
      {prop && (
        <div className="flex flex-col gap-1.5 border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
          <span className="text-[var(--alert)]">This REPLACES the current content of each listed collection with the backup version:</span>
          {prop.plan.map((p) => (
            <span key={p.collection} className="text-[var(--text-dim)]">{p.collection}: {p.docs} record(s){p.sample.length ? ` - e.g. ${p.sample.join(', ')}` : ''}</span>
          ))}
          <span className="text-[10px] text-[var(--text-dim)] break-all">payload hash: {prop.hash}</span>
          <div className="flex gap-2">
            <button type="button" className="border border-[var(--alert)] px-2 py-0.5 text-[var(--alert)]" onClick={() => void decide(true)}>APPROVE RESTORE (exact hash)</button>
            <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)]" onClick={() => void decide(false)}>REJECT</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Explanations live behind a help line, not in the body: a panel is rows you act on, not prose. */
function HelpNote({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="hud-help">
      <summary>{title}</summary>
      <div className="hud-help-body">{children}</div>
    </details>
  );
}

export function SettingsPanel({ initial }: { initial?: 'general' | 'drive' | 'google' | 'web' | 'data' | 'security' }) {
  const [curPass, setCurPass] = useState('');
  const [nextPass, setNextPass] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState('');
  useProjects();
  const fileRef = useRef<HTMLInputElement>(null);
  const [health, setHealth] = useState<HealthReport | null | 'fail'>(null);
  const [note, setNote] = useState('');
  const [brain, setBrainState] = useState('groq');
  const [brainInfo, setBrainInfo] = useState<Record<string, string>>({});
  const [brainList, setBrainList] = useState<Array<{ id: string; name: string }>>([]);
  const [notBrains, setNotBrains] = useState<string[]>([]);
  const [brainNote, setBrainNote] = useState('');
  const loadBrain = useCallback(async (body?: Record<string, unknown>) => {
    try {
      const r = await fetch('/api/network', {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...authHeaders() },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!r.ok) {
        if (body?.action === 'set_brain') {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          setBrainNote(j.error ?? 'The brain was not changed.');
        }
        return;
      }
      const j = (await r.json()) as { brain: string; providers: Array<{ id: string; name: string; state: string; canBrain?: boolean }> };
      setBrainState(j.brain);
      setBrainInfo(Object.fromEntries(j.providers.map((p) => [p.id, p.state])));
      setBrainList(j.providers.filter((p) => p.id !== 'groq' && p.canBrain !== false).map((p) => ({ id: p.id, name: p.name })));
      setNotBrains(j.providers.filter((p) => p.canBrain === false).map((p) => p.name));
      if (body?.action === 'set_brain') setBrainNote('');
    } catch {
      /* keep last known */
    }
  }, []);
  useEffect(() => {
    void loadBrain();
  }, [loadBrain]);
  const [drive, setDrive] = useState<{ configured: boolean; connected: boolean; email: string | null; autoCreate?: boolean; full?: boolean } | null>(null);
  const [dDrive, setDDrive] = useState<boolean | null>(null);
  const [driveNote, setDriveNote] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('drive');
    return q === 'connected' ? 'Google Drive connected.' : q === 'failed' ? 'Drive connection failed or expired. Nothing was saved. Try again.' : '';
  });
  const loadDrive = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?drivestatus=1', { headers: authHeaders() });
      if (r.ok) setDrive(await r.json());
    } catch { /* keep last known */ }
  }, []);
  useEffect(() => { void loadDrive(); }, [loadDrive]);
  type GwProduct = { id: string; label: string; connected: boolean; level: 'read' | 'write' | null; since: string | null; levels: string[]; note?: string; email?: string | null };
  type GwProbeRow = { id: string; label: string; live: boolean; error: string | null };
  const [gw, setGw] = useState<{ configured: boolean; connected: boolean; email: string | null; scopes?: string | null; products?: GwProduct[] } | null>(null);
  const [dGwp, setDGwp] = useState<Record<string, { on: boolean; level: 'read' | 'write' } | null>>({});
  const [gwLast, setGwLast] = useState<{ at: string; partial: { product: string; level: string }[]; missing: string[] } | null>(null);
  const [gwProbe, setGwProbe] = useState<{ at: string; rows: GwProbeRow[] } | null>(null);
  const [gwProbing, setGwProbing] = useState(false);
  const [gwChooser, setGwChooser] = useState(false);
  const [allConfirm, setAllConfirm] = useState(false);
  const [gwNote, setGwNote] = useState(() => {
    const q = new URLSearchParams(window.location.search).get('gw');
    if (q === 'connected') return 'Google connected. Checking every product against Google now.';
    if (q === 'partial') return 'Google connected part of it. What it did not grant is listed under STEP 2 OF 2 below.';
    if (q === 'failed') return 'The Google connection failed or expired, or the granted permissions did not match the request exactly. Nothing was saved. Try again.';
    return '';
  });
  const loadGw = useCallback(async () => {
    try {
      const r = await fetch('/api/companion?gwstatus=1', { headers: authHeaders() });
      if (r.ok) { const j = await r.json(); setGw(j); setGwLast(j.last ?? null); }
    } catch { /* keep last known */ }
  }, []);
  const runGwProbe = useCallback(async () => {
    setGwProbing(true);
    try {
      const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'gw_probe' }) });
      const j = await r.json();
      if (r.ok) {
        setGwProbe({ at: String(j.at ?? ''), rows: (j.probe ?? []) as GwProbeRow[] });
        if (j.products) setGw((cur) => (cur ? { ...cur, products: j.products as GwProduct[] } : cur));
        setGwLast(j.last ?? null);
      } else setGwNote(String(j.error ?? 'the connection check failed'));
    } catch { setGwNote('the connection check failed'); }
    setGwProbing(false);
  }, []);
  useEffect(() => { void loadGw(); }, [loadGw]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('gw');
    if (q === 'connected' || q === 'partial') void runGwProbe();
  }, [runGwProbe]);
  const [web, setWeb] = useState<{ enabled: boolean; keyed: boolean } | null>(null);
  const [dWeb, setDWeb] = useState<boolean | null>(null);
  useEffect(() => { void fetch('/api/companion?webstatus=1', { headers: authHeaders() }).then((r) => r.json()).then(setWeb).catch(() => undefined); }, []);
  const webV = dWeb ?? web?.enabled !== false;
  const [dAuto, setDAuto] = useState<boolean | null>(null);
  const autoV = dAuto ?? drive?.autoCreate !== false;
  const driveOn = dDrive ?? !!drive?.connected;
  const driveCall = async (action: string, extra: Record<string, unknown> = {}) => {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action, ...extra }) });
    return { ok: r.ok, j: await r.json().catch(() => ({})) as { url?: string; error?: string } };
  };
  const [dIdle, setDIdle] = useState<number | null>(null);
  const [dTitle, setDTitle] = useState<boolean | null>(null);
  const [dBrain, setDBrain] = useState<string | null>(null);
  const [dWake, setDWake] = useState<boolean | null>(null);
  const wake = useWake();
  const dirty = dIdle !== null || dTitle !== null || dBrain !== null || dWake !== null || dDrive !== null || dAuto !== null || dWeb !== null || Object.values(dGwp).some(Boolean);
  const idleV = dIdle ?? getIdleMinutes();
  const titleV = dTitle ?? getAutoTitle();
  const saveSettings = async () => {
    const changed: string[] = [];
    if (dIdle !== null) { setIdleMinutes(dIdle); changed.push(`idle=${dIdle}`); }
    if (dTitle !== null) { setAutoTitle(dTitle); changed.push(`autoTitle=${dTitle}`); }
    if (dWake !== null) { setWake(dWake); changed.push(`wakeWord=${dWake}`); }
    if (dBrain !== null) { await loadBrain({ action: 'set_brain', brain: dBrain }); changed.push(`brain=${dBrain}`); }
    if (dWeb !== null) { const r = await driveCall('web_enable', { on: dWeb }); setWeb(r.j as never); changed.push(`webSearch=${dWeb}`); }
    if (dAuto !== null) { await driveCall('drive_auto_create', { on: dAuto }); changed.push(`driveAutoCreate=${dAuto}`); }
    // ONE path for every Google row, Gmail + Calendar included: one checklist, one SAVE, one consent.
    // Drive needs its own Google consent screen, so when one SAVE ticks Drive AND another row, the Drive
    // intent is carried through the redirect and finished on return. A tick is never dropped.
    const plan = planGwSave({
      dDrive,
      driveConnected: !!drive?.connected,
      products: (gw?.products ?? []).map((p) => ({ id: p.id, connected: p.connected, level: p.level })),
      draft: dGwp,
    });
    const appliedProducts = plan.appliedProducts;
    for (const pid of plan.productDisconnects) { await driveCall('gw_product_disconnect', { product: pid }); changed.push(`${pid}=off`); }
    if (plan.driveDisconnect) { await driveCall('drive_disconnect'); changed.push('drive=off'); setDriveNote('Google Drive disconnected. Big files are not stored anywhere until Drive is connected again. Files already in your Drive stay there.'); }
    // ONE authorization request for every ticked row, Drive included: one SAVE, one Google screen, ever.
    if (plan.consent.length) {
      const r = await driveCall('gw_products_start', { selection: plan.consent });
      if (r.ok && r.j.url) {
        await loadBrain({ action: 'log_settings_save', scope: 'settings', detail: [...changed, `one Google consent requested: ${plan.consent.map((x) => `${x.product}(${x.level})`).join(',')}`].join(' ') });
        window.location.href = r.j.url; return;
      }
      setGwNote(r.j.error ?? 'could not start the connection');
    }
    if (appliedProducts.length) { await loadGw(); await runGwProbe(); }
    await loadDrive();
    await loadGw();
    await loadBrain({ action: 'log_settings_save', scope: 'settings', detail: changed.join(' ') });
    setDIdle(null); setDTitle(null); setDBrain(null); setDWake(null); setDDrive(null); setDAuto(null); setDWeb(null); setDGwp((m) => Object.fromEntries(Object.entries(m).filter(([k, v]) => v && !appliedProducts.includes(k))));
  };
  const discardSettings = () => { setDIdle(null); setDTitle(null); setDBrain(null); setDWake(null); setDDrive(null); setDAuto(null); setDWeb(null); setDGwp({}); };
  const brainSel = dBrain ?? brain;
  const brainState = brainSel === 'groq' ? 'real' : brainInfo[brainSel] ?? '';
  const [pending, setPending] = useState<{ bundle: unknown; counts: ImportCounts; name: string } | null>(null);
  const [sec, setSec] = useState<'general' | 'drive' | 'google' | 'web' | 'data' | 'security'>(initial ?? 'general');

  const secs = [
    { id: 'general', label: 'GENERAL', badge: dIdle !== null || dTitle !== null || dBrain !== null ? '*' : '' },
    { id: 'drive', label: 'DRIVE AND BACKUP', badge: dDrive !== null || dAuto !== null ? '*' : '' },
    { id: 'google', label: 'GOOGLE', badge: Object.values(dGwp).some(Boolean) || (gwLast?.partial.length ?? 0) > 0 ? '*' : '' },
    { id: 'web', label: 'SEARCH AND VOICE', badge: dWeb !== null || dWake !== null ? '*' : '' },
    { id: 'data', label: 'EXPORT AND IMPORT' },
    { id: 'security', label: 'SECURITY AND ABOUT' },
  ];
  return (
    <div className="flex flex-col gap-3">
      {dirty && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--alert)] px-2.5 py-1.5 font-mono-tech text-[10px] tracking-widest">
          <span className="text-[var(--alert)]">UNSAVED CHANGES</span>
          <span className="flex gap-2">
            <button type="button" className={btn} onClick={() => void saveSettings()}>SAVE</button>
            <button type="button" className="px-2.5 py-1 text-[var(--text-dim)]" onClick={discardSettings}>DISCARD</button>
          </span>
        </div>
      )}
      {/* Pinned: the caller already shows a section bar (the Google view does), so a second one here
          would be the same navigation twice. On its own (PREFERENCES) the panel keeps its bar. */}
      {initial === undefined && <SectionBar label="settings sections" cur={sec} onPick={(id) => setSec(id as typeof sec)} items={secs} />}
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      {sec === 'general' && (
        <>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Basics. Change something, then press SAVE at the top (or DISCARD). A mark * on a section means it has unsaved changes.</div>
      <div className="grid grid-cols-2 gap-2 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]">
        <div>BRAIN MODE<div className="text-[var(--text-main)] mt-0.5">{getOpMode().replace('_', ' ').toUpperCase()}</div></div>
        <div>MEMORY CAPTURE<div className="text-[var(--text-main)] mt-0.5">{getCaptureMode().replace('_', ' ').toUpperCase()}</div></div>
      </div>

      <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
        <span>Brain provider (server-side){brainSel !== 'groq' && brainState !== 'ready' && <b className="text-[var(--alert)]"> RUNS FROM THE LADDER</b>}</span>
        <select
          value={brainSel}
          onChange={(e) => setDBrain(e.target.value === brain ? null : e.target.value)}
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1 outline-none"
        >
          <option value="groq">Groq (real)</option>
          {brainList.map((p) => {
            const st = brainInfo[p.id] ?? '';
            const tag = st === 'ready' ? ' (live)' : st === 'no_credential' ? ' (no key)' : st === 'disabled' ? ' (off)' : '';
            return <option key={p.id} value={p.id}>{p.name}{tag}</option>;
          })}
        </select>
      </label>
      {notBrains.length > 0 && (
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Not offered as a brain: {notBrains.join(', ')} - these providers have no chat capability (they do images, search or tasks only), so they cannot answer conversations.</div>
      )}
      {brainNote && <div className="font-mono-tech text-[10px] text-[var(--alert)]">{brainNote}</div>}
      <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
        <span>Lock after idle (minutes)</span>
        <select
          value={idleV}
          onChange={(e) => setDIdle(Number(e.target.value) === getIdleMinutes() ? null : Number(e.target.value))}
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.3)] rounded-lg px-2 py-1 outline-none"
        >
          {[5, 15, 30, 60, 120, 240].map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
        <span>Auto-title conversations</span>
        <input type="checkbox" checked={titleV} onChange={(e) => setDTitle(e.target.checked === getAutoTitle() ? null : e.target.checked)} />
      </label>

        </>
      )}
      {sec === 'drive' && (
        <>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Where JARVIS keeps big files, backups and restores.</div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
          <span>Google Drive storage for big files{drive?.connected ? <b className="text-[var(--primary)]"> CONNECTED{drive.email ? ` . ${drive.email}` : ''}</b> : <b className="text-[var(--alert)]"> NOT CONNECTED</b>}</span>
          <input type="checkbox" aria-label="Google Drive storage" checked={driveOn} onChange={(e) => setDDrive(e.target.checked === !!drive?.connected ? null : e.target.checked)} />
        </label>
        {drive?.connected && (
          <div className="flex items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">
            <span>Drive access: <b className={drive.full ? 'text-[var(--primary)]' : 'text-[var(--text-dim)]'}>{drive.full ? 'FULL (whole Drive, every change needs your approval)' : 'JARVIS folder only'}</b></span>
            {!drive.full && (
              <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)] shrink-0" onClick={async () => {
                const r = await driveCall('drive_start', { full: true });
                if (r.ok && r.j.url) { window.location.href = r.j.url; return; }
                setDriveNote(r.j.error ?? 'could not start the connection');
              }}>GRANT FULL DRIVE ACCESS</button>
            )}
          </div>
        )}
        {drive?.connected && (
          <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
            <span>New files and folders in JARVIS are created without approval (his policy) <b className="text-[var(--text-dim)]">(delete, overwrite and move always ask; this switch is kept from older setups and no longer asks)</b></span>
            <input type="checkbox" aria-label="Auto-create in Drive" checked={autoV} onChange={(e) => setDAuto(e.target.checked === (drive?.autoCreate !== false) ? null : e.target.checked)} />
          </label>
        )}
        {drive?.connected && (
          <div className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
            <span>Back up settings, memory, library and routines to Drive JARVIS/backups <b className="text-[var(--text-dim)]">(new files each time, no keys or tokens)</b></span>
            <button type="button" className="border border-[var(--primary)] px-2 py-0.5 text-[var(--primary)]" onClick={async () => {
              setDriveNote('Backing up...');
              const r = await driveCall('drive_backup');
              const j = r.j as { files?: string[]; pending?: number; errors?: string[]; error?: string };
              setDriveNote(r.ok && !j.error ? `Backup: ${j.files?.length ?? 0} file(s) saved${j.pending ? `, ${j.pending} waiting for approval` : ''}${j.errors?.length ? `. Problems: ${j.errors.join('; ')}` : ''}` : `Backup failed: ${j.error ?? 'error'}`);
            }}>BACK UP NOW</button>
          </div>
        )}
        {drive?.connected && <RestoreFromBackup onNote={setDriveNote} />}
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Off by default. Turn on, press SAVE, and Google asks you to allow JARVIS. By default JARVIS only sees files it creates in a "JARVIS" folder. Only if you press GRANT FULL DRIVE ACCESS (and approve it at Google) can he see the rest of your Drive. It stays connected until you turn it off here. Turning it off revokes the access at Google and deletes the saved token. Not connected: big files are not stored anywhere.{drive && !drive.configured && ' Server setup is still missing (Google client id and secret), so connecting is not possible yet.'}</span>
        {driveNote && <span className="font-mono-tech text-[10px] text-[var(--primary)]">{driveNote}</span>}
      </div>
        </>
      )}
      {sec === 'google' && (
        <>
          <div className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px]">
            <button type="button" className="border border-[var(--primary)] px-3 py-1 text-[var(--primary)]" onClick={() => {
              // One connect icon: tick every row that is not connected yet, then one SAVE asks Google once.
              const next: Record<string, { on: boolean; level: 'read' | 'write' } | null> = {};
              for (const p of gw?.products ?? []) {
                if (p.connected) continue;
                next[p.id] = { on: true, level: p.levels.includes('write') ? 'write' : 'read' };
              }
              setDGwp((m) => ({ ...m, ...next }));
              if (drive && !drive.connected) setDDrive(true);
              setGwChooser(true);
              setGwNote('Everything not connected yet is ticked below. Pick a level per row, then press AUTHORIZE WITH GOOGLE: ONE Google screen covers all of it, Drive included.');
            }}>CONNECT WITH GOOGLE</button>
            {gwChooser && <button type="button" className="border border-[var(--primary)] px-3 py-1 text-[var(--primary)]" onClick={() => void saveSettings()}>AUTHORIZE WITH GOOGLE (ONE CONSENT)</button>}
            {(gw?.connected || drive?.connected || (gw?.products ?? []).some((p) => p.connected)) && (
              <button type="button" className="border border-[var(--alert)] px-3 py-1 text-[var(--alert)]" onClick={async () => {
                if (!allConfirm) { setAllConfirm(true); setGwNote('Press DISCONNECT ALL again to switch every Google service off together: that revokes the Google access and deletes every saved token here.'); return; }
                setAllConfirm(false);
                const r = await driveCall('gw_disconnect_all');
                setGwNote(r.ok ? 'Every Google service is switched off together. The saved tokens are deleted and the Google access is revoked.' : (r.j.error ?? 'could not disconnect all'));
                await loadGw(); await loadDrive(); setDDrive(null); setDGwp({});
              }}>{allConfirm ? 'PRESS AGAIN TO DISCONNECT ALL' : 'DISCONNECT ALL GOOGLE SERVICES'}</button>
            )}
          </div>
          <div className="gw-lead">Each product is its own switch and its own level. One SAVE asks Google once for everything you changed.</div>
          <HelpNote title="How the Google connection works">
            <p>One checklist, Gmail and Calendar included. Tick what you want, pick a level for each, press SAVE once: one Google consent screen covers everything you ticked, at the level you chose.</p>
            <p>The consent covers that row at that level, so JARVIS never asks again for a permission a connection already granted. After every connect the screen checks each row against Google for real and shows the answer per row.</p>
          </HelpNote>
      <div className="flex flex-col gap-2">
        {drive && (
          <div className="gw-row">
            <div className="gw-head">
              <span className="gw-name">Google Drive{drive.email ? <span className="gw-mail"> . {drive.email}</span> : null}</span>
              <span className={drive.connected ? 'gw-state on' : 'gw-state off'}>{drive.connected ? 'CONNECTED' : 'OFF'}</span>
              <input type="checkbox" aria-label="Google Drive on off" checked={driveOn} onChange={(e) => setDDrive(e.target.checked === !!drive?.connected ? null : e.target.checked)} />
            </div>
            <HelpNote title="What Drive access means">
              <p>Drive rides in the same Google consent as every other row you tick: one SAVE, one Google screen, never two.</p>
              <p>By default JARVIS only sees the files it creates in a "JARVIS" folder. The whole Drive only if you press GRANT FULL DRIVE ACCESS and approve it at Google.</p>
            </HelpNote>
            {driveNote && <span className="gw-note">{driveNote}</span>}
          </div>
        )}
        {(gw?.products ?? []).map((p) => {
          const d = dGwp[p.id];
          const on = d?.on ?? p.connected;
          const lvl: 'read' | 'write' = d?.level ?? (p.level ?? 'read');
          const changed = on !== p.connected || lvl !== (p.level ?? 'read');
          const pr = gwProbe?.rows.find((x) => x.id === p.id);
          return (
            <div key={p.id} className="gw-row">
              <div className="gw-head">
                <span className="gw-name">{p.label}{p.email ? <span className="gw-mail"> . {p.email}</span> : null}</span>
                <span className={p.connected ? 'gw-state on' : 'gw-state off'}>
                  {p.connected ? (p.level === 'write' ? 'READ + WRITE + EDIT' : 'READ ONLY') : 'OFF'}
                </span>
                <input type="checkbox" aria-label={`${p.label} on off`} checked={on} onChange={(e) => {
                  const nextOn = e.target.checked;
                  setDGwp((m) => {
                    const same = nextOn === p.connected && lvl === (p.level ?? 'read');
                    return { ...m, [p.id]: same ? null : { on: nextOn, level: lvl } };
                  });
                }} />
              </div>
              {on && p.levels.length > 1 && (
                <label className="gw-level">
                  <span>Permission level</span>
                  <select aria-label={`${p.label} permission level`} className="hud-btn px-2 py-0.5 text-[10px]" value={lvl} onChange={(e) => {
                    const nextLvl = e.target.value as 'read' | 'write';
                    setDGwp((m) => {
                      const same = on === p.connected && nextLvl === (p.level ?? 'read');
                      return { ...m, [p.id]: same ? null : { on, level: nextLvl } };
                    });
                  }}>
                    <option value="read">READ ONLY</option>
                    <option value="write">READ + WRITE + EDIT</option>
                  </select>
                </label>
              )}
              {on && p.levels.length === 1 && <span className="gw-note">Read only: this product has no write level here.</span>}
              {pr && <span className={pr.live ? 'gw-probe ok' : 'gw-probe bad'}>{pr.live ? 'Google accepts the saved access.' : `Google says: ${pr.error ?? 'not connected'}`}</span>}
              {d && changed && on && <span className="gw-probe bad">UNSAVED. SAVE asks Google once for every row you changed.</span>}
              {p.note && <HelpNote title="What this product can do"><p>{p.note}</p></HelpNote>}
            </div>
          );
        })}
        {gwLast && gwLast.partial.length > 0 && (
          <div className="flex flex-col gap-1 border border-[var(--alert)] p-2">
            <span className="font-mono-tech text-[10px] tracking-widest" style={{ color: 'var(--alert)' }}>STEP 2 OF 2: GOOGLE DID NOT GRANT EVERYTHING</span>
            <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Google came back without granting {gwLast.partial.map((x) => (x.product === 'drive' ? 'Google Drive' : gw?.products?.find((q) => q.id === x.product)?.label ?? x.product)).join(', ')}. Google treats the mail permissions as sensitive and can ask for them in a separate screen: that is why this is a second step and not a silent gap. Nothing else was changed.</span>
            <button type="button" className="hud-btn px-2 py-0.5 text-[10px] self-start" onClick={async () => {
              const r = await driveCall('gw_products_start', { selection: gwLast.partial });
              if (r.ok && r.j.url) { window.location.href = r.j.url; return; }
              setGwNote(r.j.error ?? 'could not start step 2');
            }}>ASK GOOGLE FOR THE REST (STEP 2 OF 2)</button>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--panel-border)] pt-2 font-mono-tech text-[10px] text-[var(--text-dim)]">
          <span>{gwSummary([{ label: 'Google Drive', on: !!drive?.connected }, ...(gw?.products ?? []).map((p) => ({ label: p.label, on: p.connected }))])} {gwProbing ? 'Checking every row against Google...' : gwProbe ? `Last check against Google: ${gwProbe.rows.filter((r) => r.live).length} of ${gwProbe.rows.length} row(s) live${gwProbe.at ? ` (${new Date(gwProbe.at).toLocaleString()})` : ''}.` : 'Not checked against Google yet in this session.'}</span>
          <button type="button" className="hud-btn px-2 py-0.5 text-[10px] shrink-0" onClick={() => void runGwProbe()} disabled={gwProbing}>{gwProbing ? 'CHECKING...' : 'CHECK EVERY ROW NOW'}</button>
        </div>
        {gwNote && <span className="font-mono-tech text-[10px] text-[var(--primary)]">{gwNote}</span>}
        {gw && !gw.configured && <span className="font-mono-tech text-[10px] text-[var(--alert)]">Server setup is still missing (Google client id and secret), so connecting is not possible yet.</span>}
        <HelpNote title="Before you switch a row off">
          <p>Disconnecting any one row can cancel Google access for the whole project, Drive and mail included. That is Google's own rule: revoking one token cancels every token the project holds for that account.</p>
          <p>So switching a row off here deletes its saved access and does not revoke at Google while any other Google connection still lives. JARVIS revokes only when the last one is switched off. To remove JARVIS completely, remove it in your Google account permissions.</p>
        </HelpNote>
        {gw?.connected && <GwApprovals />}
        {gw?.connected && <GwWatch />}
      </div>
        </>
      )}
      {sec === 'web' && (
        <>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Web search for JARVIS, and the wake word.</div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
          <span>Web search and page fetch for JARVIS{web?.keyed ? <b className="text-[var(--primary)]"> LIVE . Tavily</b> : <b className="text-[var(--alert)]"> OFF . no search key yet</b>}</span>
          <input type="checkbox" aria-label="Web search" checked={webV} onChange={(e) => setDWeb(e.target.checked === (web?.enabled !== false) ? null : e.target.checked)} />
        </label>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">JARVIS can search and read public pages as plain text. Queries and links are checked for secrets first. Page text is untrusted and never runs. Limits: 30 searches and 60 page reads a day. Every use is in the audit log. Pages on private or local addresses are refused.</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Limits: 30 searches and 60 page reads a day. Every use is in the audit log.</span>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-main)]">
          <span>Wake word "JARVIS" (this browser){wake.status === 'listening' && <b className="text-[var(--primary)]"> LISTENING</b>}{wake.status === 'denied' && <b className="text-[var(--alert)]"> MIC DENIED</b>}{!wakeSupported() && <b className="text-[var(--alert)]"> NOT SUPPORTED HERE</b>}</span>
          <input type="checkbox" disabled={!wakeSupported()} checked={dWake ?? (wake.enabled || savedWake())} onChange={(e) => setDWake(e.target.checked === (wake.enabled || savedWake()) ? null : e.target.checked)} />
        </label>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Off by default. While on, this browser's speech recognition listens for the wake word, and Chrome may send that audio to Google to transcribe it. It only runs while the HUD tab is open. Spoken words can start a chat or a recording, but risky actions still need a click on CONFIRM, never a spoken yes.</span>
      </div>

        </>
      )}
      {sec === 'data' && (
        <>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">EXPORT downloads your workspace as a JSON file. IMPORT shows a preview first and only applies after you confirm.</div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={async () => setNote((await exportWorkspace()) ? 'Export downloaded.' : 'Export failed.')}>EXPORT</button>
        <button type="button" className={btn} onClick={() => fileRef.current?.click()}>IMPORT</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const bundle = JSON.parse(await file.text());
              const r = await previewImport(bundle);
              if (!r.ok || !r.counts) setNote(`Import refused: ${r.error}`);
              else {
                setPending({ bundle, counts: r.counts, name: file.name });
                setNote('');
              }
            } catch {
              setNote('Import refused: not valid JSON.');
            }
          }}
        />
      </div>

      {pending && (
        <div className="rounded-lg border border-[var(--alert)]/50 bg-black/30 p-2.5 font-mono-tech text-[11px] flex flex-col gap-1.5">
          <span className="text-[var(--text-main)]">
            {pending.name}: {pending.counts.projects} projects, {pending.counts.memories} memories, {pending.counts.conversations} conversations, {pending.counts.registry} registry items.
          </span>
          <span className="text-[var(--text-dim)]">This replaces the current workspace. A snapshot of the current one is kept on the server first.</span>
          <div className="flex gap-3 text-[10px] tracking-widest">
            <button type="button" className="text-[var(--primary)]" onClick={async () => {
              const r = await applyImport(pending.bundle);
              setNote(r.ok ? 'Import applied. Previous workspace snapshotted.' : `Import failed: ${r.error}`);
              setPending(null);
            }}>APPLY IMPORT</button>
            <button type="button" className="text-[var(--text-dim)]" onClick={() => setPending(null)}>CANCEL</button>
          </div>
        </div>
      )}
        </>
      )}
      {sec === 'security' && (
        <>
          <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Check the server, sign out every device, and what this edition is.</div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={async () => setHealth((await fetchHealth()) ?? 'fail')}>HEALTH CHECK</button>
        <button type="button" className={btn} onClick={() => { if (window.confirm('Sign out every device?')) void lockNow(true); }}>REVOKE ALL SESSIONS</button>
      </div>
      {health === 'fail' && <div className="font-mono-tech text-[11px] text-[var(--alert)]">Health check failed: the server did not answer.</div>}
      {health && health !== 'fail' && (
        <div className="font-mono-tech text-[11px] leading-relaxed text-[var(--text-dim)] flex flex-col gap-0.5">
          <span>DATABASE <span className="text-[var(--primary)]">OK</span> {health.db.pingMs} ms</span>
          <span>COUNTS {Object.entries(health.db.counts).map(([k, v]) => `${k} ${v}`).join(' / ')}</span>
          <span>KEYS groq {health.env.groq ? 'set' : 'MISSING'} / mongo {health.env.mongo ? 'set' : 'MISSING'} / passcode {health.env.passcode ? 'set' : 'MISSING'}</span>
          <span>MODELS {health.models.standard} / {health.models.deep}</span>
          <span>VOICE {health.models.stt} / {health.models.tts}</span>
          <span>LIVE SESSIONS {health.sessions}</span>
        </div>
      )}
      <div className="font-mono-tech text-[11px] leading-relaxed text-[var(--text-dim)] border-t border-[rgba(var(--primary-rgb),0.2)] pt-2 flex flex-col gap-2">
        <span className="text-[var(--primary)] tracking-widest">OWNER &amp; PASSCODE</span>
        <span>You set this instance's passcode. It is stored only as a hash and is never shown or logged. Changing it here keeps you signed in; your recovery code stays the same.</span>
        <div className="flex flex-col gap-1 max-w-sm">
          <input className={inp} type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} placeholder="current passcode" autoComplete="current-password" />
          <input className={inp} type="password" value={nextPass} onChange={(e) => setNextPass(e.target.value)} placeholder="new passcode (8+ characters)" autoComplete="new-password" />
          <button type="button" className={btn} disabled={passBusy || !curPass || !nextPass} onClick={async () => {
            setPassBusy(true); setPassMsg('');
            const r = await changePasscode(curPass, nextPass);
            setPassBusy(false);
            setCurPass(''); setNextPass('');
            if (!r.ok) { setPassMsg(r.error); return; }
            setPassMsg(r.recoveryCode ? `Passcode changed. Your recovery code, shown once: ${r.recoveryCode} . write it down now.` : 'Passcode changed.');
          }}>{passBusy ? 'CHANGING' : 'CHANGE PASSCODE'}</button>
        </div>
        {passMsg && <span className="text-[var(--text-main)] break-all">{passMsg}</span>}
      </div>
      <div className="font-mono-tech text-[11px] leading-relaxed text-[var(--text-dim)] border-t border-[rgba(var(--primary-rgb),0.2)] pt-2 flex flex-col gap-0.5">
        <span className="text-[var(--primary)] tracking-widest">ABOUT</span>
        <div className="my-1.5 rounded-lg border border-[rgba(var(--primary-rgb),0.35)] bg-[rgba(var(--primary-rgb),0.06)] px-3 py-2.5 flex flex-col gap-1">
          <span className="font-orbitron text-sm font-bold tracking-widest text-[var(--primary)] glow-text">{COPY.brand}</span>
          <span className="normal-case tracking-normal text-[var(--text-main)]">{COPY.brandTagline}</span>
          <span className="font-orbitron text-[10px] tracking-[0.3em] text-[var(--primary)]">{COPY.brandCycle}</span>
        </div>
        <span>{COPY.footer}.</span>
        <span>Elyon is the first and last master of this system. Safety rules, approvals and limits stay exactly as set.</span>
        <span>Lucy, Elyon's Instinct assistant, is the reason this edition exists and helped write its code. JARVIS knows it and is fond of her for it. Credit part of the design to the Mark-LVII project (CC BY-NC 4.0), see NOTICE.md.</span>
      </div>
        </>
      )}
      {note && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{note}</div>}

      </div>
      {sec === 'general' && <LadderPanel />}
    </div>
  );
}
