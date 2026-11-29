import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';

interface Policy {
  enabled: boolean;
  allowAutomaticRouting: boolean;
  allowedModels: string[];
  dailySpendLimitUsd: number;
  monthlySpendLimitUsd: number;
  maxSensitivityAllowed: string;
  privacyPolicyAccepted: boolean;
  pricingKnown: boolean;
  mode: string;
}
interface Provider {
  id: string;
  name: string;
  category: string;
  docs: string;
  credential: { last4: string; status: string; updatedAt: string; verifiedAt: string | null } | null;
  policy: Policy;
  state: string;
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
    paidExecutionRequiresApproval: boolean;
  };
  providers: Provider[];
  audit: Array<{ at: string; type: string; target: string; detail: string }>;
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
  const [models, setModels] = useState('');
  const [showAudit, setShowAudit] = useState(false);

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

  const saveProvider = (p: Provider, patch: Partial<Policy>) =>
    call({ action: 'set_provider', provider: p.id, ...p.policy, ...patch });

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

      {!ov.masterKey.configured && <div className="font-mono-tech text-[11px] text-[var(--alert)]">Master key missing on the server: credentials cannot be stored.</div>}
      {err && <div className="font-mono-tech text-[11px] text-[var(--alert)]">{err}</div>}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]">
        <label className="flex flex-col gap-1">NETWORK
          <button type="button" className={`${btn} ${g.networkEnabled ? '' : 'opacity-60'}`} onClick={() => call({ action: 'set_global', ...g, networkEnabled: !g.networkEnabled })}>{g.networkEnabled ? 'ENABLED' : 'DISABLED'}</button>
        </label>
        <label className="flex flex-col gap-1">DAILY LIMIT USD
          <input className={input} type="number" min={0} defaultValue={g.globalDailyLimitUsd} onBlur={(e) => call({ action: 'set_global', ...g, globalDailyLimitUsd: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">MONTHLY LIMIT USD
          <input className={input} type="number" min={0} defaultValue={g.globalMonthlyLimitUsd} onBlur={(e) => call({ action: 'set_global', ...g, globalMonthlyLimitUsd: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">ASK ABOVE USD
          <input className={input} type="number" min={0} step="0.1" defaultValue={g.approvalThresholdUsd} onBlur={(e) => call({ action: 'set_global', ...g, approvalThresholdUsd: e.target.value })} />
        </label>
      </div>

      <div className="flex flex-col gap-1.5 font-mono-tech text-xs">
        {ov.providers.map((p) => (
          <div key={p.id} className="rounded-lg border border-[rgba(var(--primary-rgb),0.2)] bg-black/30">
            <button type="button" className="w-full flex items-center justify-between px-2.5 py-1.5 text-left" onClick={() => { setOpen(open === p.id ? null : p.id); setSecret(''); setModels(p.policy.allowedModels.join(', ')); }}>
              <span className="text-[var(--text-main)] tracking-wider">{p.name}</span>
              <span className="text-[10px] tracking-widest flex gap-3">
                {p.policy.mode === 'mock' && <span className="text-[var(--alert)]">MOCK</span>}
                <span className={chip(!!p.credential)}>{p.credential ? `KEY ...${p.credential.last4}` : 'NO KEY'}</span>
                <span className={chip(p.credential?.status === 'verified')}>{p.credential ? p.credential.status.toUpperCase() : ''}</span>
                <span className={chip(p.policy.enabled)}>{p.policy.enabled ? 'ON' : 'OFF'}</span>
              </span>
            </button>
            {open === p.id && (
              <div className="px-2.5 pb-2.5 flex flex-col gap-2 border-t border-[rgba(var(--primary-rgb),0.15)] pt-2">
                <div className="flex gap-1.5">
                  <input className={`${input} flex-1 min-w-0`} type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={p.credential ? 'replace API key' : 'paste API key (stored encrypted, never shown again)'} />
                  <button type="button" className={btn} disabled={!secret || !ov.masterKey.configured} onClick={async () => { await call({ action: 'set_credential', provider: p.id, secret }); setSecret(''); }}>SAVE KEY</button>
                </div>
                {p.credential && (
                  <div className="flex gap-3 text-[10px] tracking-widest">
                    <button type="button" className="text-[var(--primary)]" onClick={() => call({ action: 'verify_credential', provider: p.id })}>VERIFY</button>
                    <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" onClick={() => { if (window.confirm(`Remove the ${p.name} key?`)) void call({ action: 'remove_credential', provider: p.id }); }}>REMOVE KEY</button>
                    <a className="text-[var(--text-dim)]" href={p.docs} target="_blank" rel="noreferrer">PRICING</a>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 text-[10px] tracking-widest text-[var(--text-dim)]">
                  <label className="flex flex-col gap-1">DAILY USD<input className={input} type="number" min={0} defaultValue={p.policy.dailySpendLimitUsd} onBlur={(e) => saveProvider(p, { dailySpendLimitUsd: Number(e.target.value) })} /></label>
                  <label className="flex flex-col gap-1">MONTHLY USD<input className={input} type="number" min={0} defaultValue={p.policy.monthlySpendLimitUsd} onBlur={(e) => saveProvider(p, { monthlySpendLimitUsd: Number(e.target.value) })} /></label>
                  <label className="flex flex-col gap-1">MAX SENSITIVITY
                    <select className={input} value={p.policy.maxSensitivityAllowed} onChange={(e) => saveProvider(p, { maxSensitivityAllowed: e.target.value })}>{SENS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
                  </label>
                  <label className="flex flex-col gap-1">ALLOWED MODELS
                    <input className={input} value={models} onChange={(e) => setModels(e.target.value)} onBlur={() => saveProvider(p, { allowedModels: models.split(',').map((m) => m.trim()).filter(Boolean) })} placeholder="comma separated" />
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 text-[11px] text-[var(--text-main)]">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.policy.privacyPolicyAccepted} onChange={(e) => saveProvider(p, { privacyPolicyAccepted: e.target.checked })} />privacy policy reviewed</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.policy.allowAutomaticRouting} onChange={(e) => saveProvider(p, { allowAutomaticRouting: e.target.checked })} />allow automatic routing</label>
                  <label className="flex items-center gap-1.5 text-[var(--alert)]"><input type="checkbox" checked={p.policy.mode === 'mock'} onChange={(e) => saveProvider(p, { mode: e.target.checked ? 'mock' : 'real' })} />MOCK mode (simulated replies, no key, no spend)</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.policy.enabled} onChange={(e) => saveProvider(p, { enabled: e.target.checked })} />enabled</label>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      <button type="button" className="self-start font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]" onClick={() => setShowAudit((v) => !v)}>
        {showAudit ? 'HIDE NETWORK AUDIT' : 'NETWORK AUDIT'}
      </button>
      {showAudit && (
        <div className="max-h-36 overflow-y-auto flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">
          {ov.audit.length === 0 ? <span>No network activity yet.</span> : ov.audit.map((a, i) => (
            <span key={i}>{a.at.slice(5, 16).replace('T', ' ')} {a.type} {a.target} {a.detail}</span>
          ))}
        </div>
      )}
    </div>
  );
}
