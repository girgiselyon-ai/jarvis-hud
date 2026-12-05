import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Policy {
  enabled: boolean;
  allowAutomaticRouting: boolean;
  allowedModels: string[];
  dailySpendLimitUsd: number | null;
  monthlySpendLimitUsd: number;
  maxSensitivityAllowed: string;
  privacyPolicyAccepted: boolean;
  pricingKnown: boolean;
  mode: string;
  localCheck?: { ok: boolean; at: string; detail: string };
}
interface Provider {
  id: string;
  name: string;
  category: string;
  docs: string;
  keyLink: string;
  keyHow: string;
  credential: { last4: string; status: string; updatedAt: string; verifiedAt: string | null; verifyNote?: string } | null;
  dayUsd?: number;
  policy: Policy;
  state: string;
  local?: boolean;
  baseUrl?: string;
}
interface Overview {
  masterKey: { configured: boolean };
  global: {
    networkEnabled: boolean;
    killSwitch: { active: boolean; at: string | null; reason: string };
    globalDailyLimitUsd: number;
    globalMonthlyLimitUsd: number;
    maxProvidersPerRequest: number;
    approvalThresholdUsd: number;
    chatTurnCapUsd?: number;
    paidExecutionRequiresApproval: boolean;
  };
  providers: Provider[];
  records?: Array<{ id: string; capabilities: Record<string, string> }>;
  audit: Array<{ at: string; type: string; target: string; detail: string }>;
}

/** Stage 4: the declared capability matrix, shown per provider. Only live / planned / not-wired are listed; not_offered is omitted. */
const CAP_LABELS: Array<[string, string]> = [['brain', 'BRAIN'], ['images', 'IMAGES'], ['search', 'SEARCH'], ['video', 'VIDEO'], ['voice', 'VOICE'], ['browser', 'BROWSER'], ['maps', 'MAPS'], ['sources', 'SEARCH YOUR SOURCES']];
function CapabilityLines({ caps }: { caps: Record<string, string> }) {
  const pick = (st: string) => CAP_LABELS.filter(([k]) => caps[k] === st).map(([, l]) => l);
  const live = pick('live'); const planned = pick('planned'); const notWired = pick('not_wired');
  return (
    <div className="text-[10px] tracking-widest flex flex-col gap-0.5">
      {live.length > 0 && <span className="text-[var(--primary)]">CAN DO: {live.join(' . ')}</span>}
      {planned.length > 0 && <span className="text-[var(--accent)]">PLANNED: {planned.join(' . ')}</span>}
      {notWired.length > 0 && <span className="text-[var(--text-dim)]">AT THE COMPANY, NOT WIRED HERE YET: {notWired.join(' . ')}</span>}
    </div>
  );
}

const SENS = ['public', 'internal', 'confidential', 'highly_sensitive'];
const chip = (ok: boolean) => (ok ? 'text-[var(--primary)]' : 'text-[var(--text-dim)]');
const input = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'px-2.5 py-1 rounded-lg border border-[rgba(var(--primary-rgb),0.4)] font-mono-tech text-[10px] tracking-widest text-[var(--primary)]';

export function NetworkPanel() {
  const [ov, setOv] = useState<Overview | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [secret, setSecret] = useState('');
  const [mList, setMList] = useState<Record<string, { models: string[]; source: string; why: string; busy?: boolean }>>({});
  const loadModels = async (id: string) => {
    setMList((m) => ({ ...m, [id]: { models: m[id]?.models ?? [], source: '', why: '', busy: true } }));
    try {
      const r = await fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'list_models', provider: id }) });
      const j = await r.json();
      setMList((m) => ({ ...m, [id]: r.ok ? { models: j.models ?? [], source: j.source ?? '', why: j.why ?? '' } : { models: [], source: '', why: j.error ?? 'refused' } }));
    } catch { setMList((m) => ({ ...m, [id]: { models: [], source: '', why: 'network link unavailable' } })); }
  };
  const [gDraft, setGDraft] = useState<Record<string, unknown>>({});
  const [pDraft, setPDraft] = useState<Record<string, Partial<Policy>>>({});
  const [tProv, setTProv] = useState('openai');
  const [tSens, setTSens] = useState('internal');
  const [tPrompt, setTPrompt] = useState('');
  const [tRes, setTRes] = useState<Record<string, any> | null>(null);
  const [tBusy, setTBusy] = useState(false);
  const [localMsg, setLocalMsg] = useState<Record<string, string>>({});
  const testLocal = async (id: string, baseUrl: string) => {
    setLocalMsg((m) => ({ ...m, [id]: 'testing from this browser...' }));
    let ok = false;
    let detail = '';
    try {
      const r = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, { signal: AbortSignal.timeout(8000) });
      ok = r.ok;
      detail = r.ok ? 'endpoint answered' : `HTTP ${r.status}`;
    } catch (e) {
      detail = (e instanceof Error ? e.message : 'unreachable').slice(0, 80);
    }
    setLocalMsg((m) => ({ ...m, [id]: ok ? `REACHABLE (${detail})` : `UNREACHABLE (${detail}). Ollama: OLLAMA_ORIGINS="${location.origin}" ollama serve - LM Studio: enable CORS.` }));
    await call({ action: 'local_check', provider: id, ok, detail });
  };
  const runDispatch = async (approvalId?: string) => {
    setTBusy(true);
    try {
      const r = await fetch('/api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ provider: tProv, sensitivity: tSens, prompt: tPrompt, approvalId }) });
      setTRes(await r.json());
    } catch {
      setTRes({ status: 'failed', reason: 'gateway unreachable' });
    }
    setTBusy(false);
    void call();
  };
  const decide = async (approve: boolean) => {
    if (!tRes?.approvalId) return;
    const r = await fetch('/api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'decide', approvalId: tRes.approvalId, fingerprint: tRes.fingerprint, approve }) });
    const j = await r.json();
    if (approve && j.ok) await runDispatch(tRes.approvalId);
    else setTRes({ status: j.ok ? 'rejected' : 'failed', reason: j.error ?? 'you rejected this request' });
  };
  const dirty = Object.keys(gDraft).length > 0 || Object.keys(pDraft).length > 0;

  const call = useCallback(async (body?: Record<string, unknown>) => {
    try {
      const r = await fetch('/api/network', {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...authHeaders() },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const j = await r.json();
      if (!r.ok) {
        setErr(j.error ?? 'request refused');
        return;
      }
      setErr('');
      setOv(j as Overview);
    } catch {
      setErr('network link unavailable');
    }
  }, []);

  useEffect(() => {
    void call();
  }, [call]);

  if (!ov) return (
    <div className="hud-panel corner-brackets p-4 font-mono-tech text-[11px] text-[var(--text-dim)]">09 // INTELLIGENCE NETWORK {err || 'loading...'}</div>
  );
  const g = ov.global;
  const killed = g.killSwitch.active;

  const editProvider = (p: Provider, patch: Partial<Policy>) =>
    setPDraft((d) => ({ ...d, [p.id]: { ...(d[p.id] ?? {}), ...patch } }));
  const editGlobal = (patch: Record<string, unknown>) => setGDraft((d) => ({ ...d, ...patch }));
  const gv = <K extends keyof Overview['global']>(k: K) => (k in gDraft ? gDraft[k as string] : g[k]) as Overview['global'][K];
  const pol = (p: Provider): Policy => ({ ...p.policy, ...(pDraft[p.id] ?? {}) });
  // One click connects an image/search provider, like the old IMAGES chain CONNECT did:
  // save the key, switch the provider on with its current limits, and verify the key.
  const saveKey = async (p: Provider) => {
    await call({ action: 'set_credential', provider: p.id, secret });
    setSecret('');
    if (p.category === 'image' || p.category === 'search') {
      const cur = pol(p);
      await call({ action: 'set_provider', provider: p.id, enabled: true, allowAutomaticRouting: cur.allowAutomaticRouting, allowedModels: cur.allowedModels, dailySpendLimitUsd: cur.dailySpendLimitUsd, monthlySpendLimitUsd: cur.monthlySpendLimitUsd, maxSensitivityAllowed: cur.maxSensitivityAllowed, privacyPolicyAccepted: cur.privacyPolicyAccepted, pricingKnown: cur.pricingKnown });
      await call({ action: 'verify_credential', provider: p.id });
    }
  };
  const saveAll = async () => {
    if (Object.keys(gDraft).length) await call({ action: 'set_global', ...g, ...gDraft });
    for (const id of Object.keys(pDraft)) {
      const p = ov.providers.find((x) => x.id === id);
      if (p) await call({ action: 'set_provider', provider: id, ...p.policy, ...pDraft[id] });
    }
    await call({ action: 'log_settings_save', scope: 'network', detail: `global:${Object.keys(gDraft).join('+') || '-'} providers:${Object.keys(pDraft).join('+') || '-'}` });
    setGDraft({});
    setPDraft({});
  };
  const discard = () => {
    setGDraft({});
    setPDraft({});
  };

  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-3">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">09 // INTELLIGENCE NETWORK</span>
        <button
          type="button"
          onClick={() => call({ action: 'kill_switch', active: !killed, reason: killed ? '' : 'manual' })}
          className={`px-3 py-1 rounded-lg border font-mono-tech text-[10px] tracking-widest ${killed ? 'border-[var(--alert)] text-[var(--alert)] bg-[var(--alert)]/10' : 'border-[rgba(var(--primary-rgb),0.4)] text-[var(--text-dim)]'}`}
        >
          {killed ? 'KILL SWITCH ACTIVE - RELEASE' : 'KILL SWITCH'}
        </button>
      </div>

      {dirty && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--alert)] px-2.5 py-1.5 font-mono-tech text-[10px] tracking-widest">
          <span className="text-[var(--alert)]">UNSAVED CHANGES</span>
          <span className="flex gap-2">
            <button type="button" className={btn} onClick={() => void saveAll()}>SAVE</button>
            <button type="button" className="px-2.5 py-1 text-[var(--text-dim)]" onClick={discard}>DISCARD</button>
          </span>
        </div>
      )}
      {!ov.masterKey.configured && <div className="font-mono-tech text-[11px] text-[var(--alert)]">Master key missing on the server: credentials cannot be stored.</div>}
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}

      <div className="grid grid-cols-2 gap-2 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]">
        <label className="flex flex-col gap-1">NETWORK
          <button type="button" className={`${btn} ${gv('networkEnabled') ? '' : 'opacity-60'}`} onClick={() => editGlobal({ networkEnabled: !gv('networkEnabled') })}>{gv('networkEnabled') ? 'ENABLED' : 'DISABLED'}</button>
        </label>
        <label className="flex flex-col gap-1">ASK ABOVE USD (a call estimated above this asks first)
          <input className={input} type="number" min={0} step="0.1" value={String(gv('approvalThresholdUsd'))} onChange={(e) => editGlobal({ approvalThresholdUsd: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">GLOBAL MONTHLY USD (hard stop across every provider, chat included)
          <input className={input} type="number" min={0} step="1" value={String(gv('globalMonthlyLimitUsd'))} onChange={(e) => editGlobal({ globalMonthlyLimitUsd: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">ONE CHAT REPLY ABOVE USD (refuses, never downgrades)
          <input className={input} type="number" min={0} step="0.01" value={String(gv('chatTurnCapUsd') ?? 0.1)} onChange={(e) => editGlobal({ chatTurnCapUsd: e.target.value })} />
        </label>
      </div>
      <div className="text-[10px] tracking-widest text-[var(--text-dim)]">MONTHLY per provider is that provider's hard stop, and the global monthly above stops every provider together (chat included). DAILY only flashes the HUD red when crossed: it never blocks.</div>

      <div className="flex flex-col gap-1.5 font-mono-tech text-xs">
        {ov.providers.map((p) => (
          <div key={p.id} className="rounded-lg border border-[rgba(var(--primary-rgb),0.2)] bg-black/30">
            <button type="button" className="w-full flex items-center justify-between px-2.5 py-1.5 text-left" onClick={() => { setOpen(open === p.id ? null : p.id); setSecret(''); if (open !== p.id && !mList[p.id] && p.category !== 'image' && p.category !== 'search') void loadModels(p.id); }}>
              <span className="text-[var(--text-main)] tracking-wider">{p.name}{(p.category === 'image' || p.category === 'search') && <span className="text-[10px] tracking-widest text-[var(--text-dim)]"> {p.category === 'image' ? '. IMAGES' : '. SEARCH'}</span>}</span>
              <span className="text-[10px] tracking-widest flex gap-3">
                {p.local && <span className="text-[var(--accent)]">LOCAL</span>}
                <span className={chip(!!p.credential)}>{p.credential ? `KEY ...${p.credential.last4}` : p.local ? 'NO KEY NEEDED' : 'NO KEY'}</span>
                <span className={chip(p.credential?.status === 'verified')} title={p.credential?.verifyNote ?? ''}>{p.credential ? p.credential.status.toUpperCase() : ''}</span>
                <span className={chip(pol(p).enabled)}>{pol(p).enabled ? 'ON' : 'OFF'}</span>
                {typeof p.dayUsd === 'number' && typeof pol(p).dailySpendLimitUsd === 'number' && p.dayUsd > (pol(p).dailySpendLimitUsd ?? Infinity) && <span className="text-[var(--alert)]">DAILY CROSSED (alert only)</span>}
              </span>
            </button>
            {open === p.id && (
              <div className="px-2.5 pb-2.5 flex flex-col gap-2 border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
                {(() => { const rec = ov.records?.find((r) => r.id === p.id); return rec ? <CapabilityLines caps={rec.capabilities} /> : null; })()}
                {p.local && (
                  <div className="flex flex-col gap-1 text-[10px] tracking-widest">
                    <div className="flex items-center gap-3">
                      <button type="button" className="text-[var(--primary)]" onClick={() => void testLocal(p.id, p.baseUrl ?? '')}>TEST</button>
                      <span className="text-[var(--text-dim)]">browser-direct from this machine, no key needed; the cloud cannot reach it, so routines and the runner skip it (logged).</span>
                    </div>
                    {localMsg[p.id] && <span className="text-[var(--accent)]">{localMsg[p.id]}</span>}
                    {pol(p).localCheck && <span className="text-[var(--text-dim)]">last check: {pol(p).localCheck!.ok ? 'reachable' : 'UNREACHABLE'} {pol(p).localCheck!.at.slice(0, 16).replace('T', ' ')} {pol(p).localCheck!.detail}</span>}
                  </div>
                )}
                {p.keyLink && !p.local && (
                  <div className="text-[10px] text-[var(--text-dim)] flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="normal-case">{p.keyHow}</span>
                    <a className="text-[var(--primary)] tracking-widest" href={p.keyLink} target="_blank" rel="noreferrer">GET A KEY &#8599;</a>
                  </div>
                )}
                {!p.local && (
                <div className="flex gap-1.5">
                  <input className={`${input} flex-1 min-w-0`} type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.id === 'cloudflare' ? (p.credential ? 'replace ACCOUNT_ID:API_TOKEN' : 'paste ACCOUNT_ID:API_TOKEN (stored encrypted, never shown again)') : p.credential ? 'replace API key' : 'paste API key (stored encrypted, never shown again)'} />
                  <button type="button" className={btn} disabled={!secret || !ov.masterKey.configured} onClick={() => void saveKey(p)}>SAVE KEY</button>
                </div>
                )}
                {p.credential && !p.local && (
                  <div className="flex gap-3 text-[10px] tracking-widest">
                    <button type="button" className="text-[var(--primary)]" onClick={() => call({ action: 'verify_credential', provider: p.id })}>VERIFY</button>
                    <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => { if (window.confirm(`Remove the ${p.name} key?`)) void call({ action: 'remove_credential', provider: p.id }); }}>REMOVE KEY</button>
                    <a className="text-[var(--text-dim)]" href={p.docs} target="_blank" rel="noreferrer">PRICING</a>
                    {p.credential.status === 'failed' && p.credential.verifyNote && <span className="normal-case tracking-normal text-[var(--alert)]">{p.credential.verifyNote}</span>}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 text-[10px] tracking-widest text-[var(--text-dim)]">
                  <label className="flex flex-col gap-1">MONTHLY USD (the hard stop; 0 blocks paid)<input className={input} type="number" min={0} value={pol(p).monthlySpendLimitUsd} onChange={(e) => editProvider(p, { monthlySpendLimitUsd: Number(e.target.value) })} /></label>
                  <label className="flex flex-col gap-1">DAILY USD (alert only: the HUD flashes red when crossed, never blocks; blank = off)<input className={input} type="number" min={0} placeholder="no alert" value={pol(p).dailySpendLimitUsd ?? ''} onChange={(e) => editProvider(p, { dailySpendLimitUsd: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  {(p.category !== 'image' && p.category !== 'search') && (
                  <label className="flex flex-col gap-1">MAX SENSITIVITY
                    <select className={input} value={pol(p).maxSensitivityAllowed} onChange={(e) => editProvider(p, { maxSensitivityAllowed: e.target.value })}>{SENS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
                  </label>
                  )}
                  {(p.category !== 'image' && p.category !== 'search') && (
                  <div className="flex flex-col gap-1 col-span-2" data-testid={`models-${p.id}`}>
                    <div className="flex items-center gap-3">ALLOWED MODELS (pick; the first picked is the main one)
                      <button type="button" className="text-[var(--primary)]" onClick={() => void loadModels(p.id)}>{mList[p.id]?.busy ? 'LOADING...' : 'RELOAD LIST'}</button>
                    </div>
                    {mList[p.id] && !mList[p.id].busy && <span className="normal-case tracking-normal">{mList[p.id].source === 'live' ? 'live list from the provider' : `built-in defaults (${mList[p.id].why})`}</span>}
                    <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                      {[...new Set([...pol(p).allowedModels, ...(mList[p.id]?.models ?? [])])].map((m) => {
                        const on = pol(p).allowedModels.includes(m);
                        return <button key={m} type="button" aria-pressed={on} className={`px-1.5 py-0.5 rounded border normal-case tracking-normal ${on ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-dim)]'}`} onClick={() => editProvider(p, { allowedModels: on ? pol(p).allowedModels.filter((x) => x !== m) : [...pol(p).allowedModels, m].slice(0, 20) })}>{on ? '\u2713 ' : ''}{m}</button>;
                      })}
                    </div>
                  </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-4 text-[11px] text-[var(--text-main)]">
                  {(p.category !== 'image' && p.category !== 'search') && (
                  <>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={pol(p).privacyPolicyAccepted} onChange={(e) => editProvider(p, { privacyPolicyAccepted: e.target.checked })} />privacy policy reviewed</label>
                  <label className="flex items-center gap-1.5" title="On: JARVIS knows what this provider charges (free tier or published prices), so an ordinary call runs without asking and only an estimate above the ASK ABOVE USD limit asks first. Off: EVERY call through this provider waits for your approval."><input type="checkbox" checked={pol(p).pricingKnown} onChange={(e) => editProvider(p, { pricingKnown: e.target.checked })} />pricing known (off = every call asks first)</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={pol(p).allowAutomaticRouting} onChange={(e) => editProvider(p, { allowAutomaticRouting: e.target.checked })} />allow automatic routing</label>
                  </>
                  )}
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={pol(p).enabled} onChange={(e) => editProvider(p, { enabled: e.target.checked })} />enabled</label>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-[rgba(var(--primary-rgb),0.2)] bg-black/30 p-2.5 flex flex-col gap-2 font-mono-tech text-[11px]">
        <span className="text-[10px] tracking-widest text-[var(--text-dim)]">GATEWAY TEST (policy, DLP, budget, approval)</span>
        <div className="flex gap-1.5">
          <select className={input} value={tProv} onChange={(e) => setTProv(e.target.value)}>{ov.providers.filter((p) => p.category !== 'image' && p.category !== 'search').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <select className={input} value={tSens} onChange={(e) => setTSens(e.target.value)}>{SENS.map((x) => <option key={x} value={x}>{x}</option>)}</select>
        </div>
        <div className="flex gap-1.5">
          <input className={`${input} flex-1 min-w-0`} value={tPrompt} onChange={(e) => setTPrompt(e.target.value)} placeholder="test prompt" />
          <button type="button" className={btn} disabled={tBusy || !tPrompt} onClick={() => void runDispatch()}>SEND</button>
        </div>
        {tRes && (
          <div className="text-[var(--text-main)] break-words">
            <b className={tRes.status === 'ok' ? 'text-[var(--primary)]' : 'text-[var(--alert)]'}>{String(tRes.status).toUpperCase()}</b>{' '}
            {tRes.reason ?? ''} {tRes.text ?? ''}
            {tRes.status === 'approval_required' && (
              <span className="flex items-center gap-2 mt-1">
                <span>est ${tRes.estUsd}</span>
                <button type="button" className={btn} onClick={() => void decide(true)}>APPROVE</button>
                <button type="button" className="text-[var(--text-dim)] text-[10px]" onClick={() => void decide(false)}>REJECT</button>
              </span>
            )}
          </div>
        )}
      </div>
      <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">The network audit moved to its own AUDIT tab, after ORDER.</div>
    </div>
  );
}
