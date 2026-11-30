import { useState } from 'react';
import { MainBrainAndPermission } from './MainBrainAndPermission';

/**
 * Access Center (design mock, v1.2): more than one account per provider, each with its own label, plan/tier,
 * permissions, spend cap and on/off switch, plus which account each feature uses.
 * Nothing here is saved, no provider is called, and no real key is entered. Real keys only through the user's own
 * Connect or a vault form, never in chat, never logged, never shown back.
 */
type Plan = 'free' | 'paid' | 'mixed' | 'team';
interface Account { id: string; label: string; plan: Plan; spendCap: number; enabled: boolean; perms: { read: boolean; write: boolean; send: boolean; spend: boolean } }
interface Provider { id: string; name: string; kind: string; note: string; accounts: Account[] }

const btn = 'hud-btn px-2 py-1 font-mono-tech text-[10px] tracking-widest';
const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const acct = (id: string, label: string, plan: Plan, spendCap: number, enabled = true): Account => ({ id, label, plan, spendCap, enabled, perms: { read: true, write: false, send: false, spend: false } });
const SEED: Provider[] = [
  { id: 'google', name: 'GOOGLE', kind: 'Gemini . Gmail . Drive . Calendar', note: 'Each Google account is separate. Scopes are granted per account by the user.', accounts: [acct('g1', 'girgiselyon@gmail.com', 'paid', 0), acct('g2', 'second Google (work)', 'free', 0, false)] },
  { id: 'openai', name: 'OPENAI (CHATGPT)', kind: 'ChatGPT . images', note: 'Plus and free accounts behave differently, so the plan is per account.', accounts: [acct('o1', 'ChatGPT Plus', 'paid', 20), acct('o2', 'ChatGPT free account', 'free', 0)] },
  { id: 'anthropic', name: 'ANTHROPIC (CLAUDE)', kind: 'Claude', note: 'One account here for now. Add a second at any time.', accounts: [acct('a1', 'Claude Pro', 'paid', 20)] },
  { id: 'groq', name: 'GROQ', kind: 'fast models', note: 'No account added yet.', accounts: [] },
];
const FEATURES = ['CHAT', 'IMAGES', 'VIDEO', 'AUDIO', 'WEB SEARCH', 'FILES & DRIVE', 'CODE'];
const PLAN_LABEL: Record<Plan, string> = { free: 'FREE', paid: 'PAID', mixed: 'MIXED (partly paid)', team: 'TEAM / WORKSPACE' };

export function AccessCenter() {
  const [provs, setProvs] = useState<Provider[]>(SEED);
  const [route, setRoute] = useState<Record<string, string>>({ CHAT: 'google:g1', IMAGES: 'openai:o1', 'WEB SEARCH': 'google:g1', 'FILES & DRIVE': 'google:g1', CODE: 'anthropic:a1' });
  const patch = (pid: string, aid: string, f: (a: Account) => Account) => setProvs((ps) => ps.map((p) => (p.id !== pid ? p : { ...p, accounts: p.accounts.map((a) => (a.id !== aid ? a : f(a))) })));
  const add = (pid: string) => setProvs((ps) => ps.map((p) => (p.id !== pid ? p : { ...p, accounts: [...p.accounts, acct(`${p.id}-${p.accounts.length + 1}`, 'New account', 'free', 0, false)] })));
  const drop = (pid: string, aid: string) => setProvs((ps) => ps.map((p) => (p.id !== pid ? p : { ...p, accounts: p.accounts.filter((a) => a.id !== aid) })));
  const options = provs.flatMap((p) => p.accounts.map((a) => ({ value: `${p.id}:${a.id}`, label: `${p.name} . ${a.label} . ${PLAN_LABEL[a.plan]}` })));

  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">ACCESS CENTER . ACCOUNTS PER PROVIDER</span>
          <span className="font-mono-tech text-[10px] text-[var(--alert)]">DESIGN MOCK . NOTHING IS SAVED OR CONNECTED</span>
        </div>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          A user can have two Google accounts, two ChatGPT accounts and three Claude accounts, each free, paid or mixed.
          Every account gets its own label, plan, permissions, spend cap and on/off switch, and you choose which account each feature uses.
        </p>
        <p className="font-mono-tech text-[11px] text-[var(--alert)]">
          Every account here belongs to one user only. Accounts and keys are never shared or inherited between users, including the owner's:
          if your own account is missing, disabled or over its cap, the feature is blocked instead of borrowing someone else's.
        </p>
        <p className="font-mono-tech text-[11px] text-[var(--alert)]">
          This screen calls no provider and stores nothing yet. Real keys never go in chat: they only go through your own Connect or a vault form,
          and they are never logged or shown back.
        </p>
      </div>

      <MainBrainAndPermission />

      {provs.map((p) => (
        <div key={p.id} className="hud-panel corner-brackets p-3 flex flex-col gap-2" aria-label={`Provider ${p.name}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">{p.name} <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">. {p.kind} . {p.accounts.length} account{p.accounts.length === 1 ? '' : 's'}</span></span>
            <span className="font-mono-tech text-[10px] text-[var(--alert)]">MOCK . NO REAL CONNECTION</span>
          </div>
          <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">{p.note}</p>
          {p.accounts.length === 0 && <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">No account added. JARVIS cannot use this provider until one is connected.</p>}
          {p.accounts.map((a) => (
            <div key={a.id} className="border border-[rgba(var(--primary-rgb),0.2)] rounded p-2 flex flex-col gap-2" aria-label={`Account ${a.label}`}>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">ACCOUNT LABEL
                  <input aria-label="Account label" className={`${field} w-[190px]`} value={a.label} maxLength={60} onChange={(e) => patch(p.id, a.id, (x) => ({ ...x, label: e.target.value }))} />
                </label>
                <label className="flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">PLAN
                  <select aria-label="Plan" className={field} value={a.plan} onChange={(e) => patch(p.id, a.id, (x) => ({ ...x, plan: e.target.value as Plan }))}>
                    {(Object.keys(PLAN_LABEL) as Plan[]).map((k) => <option key={k} value={k}>{PLAN_LABEL[k]}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 font-mono-tech text-[10px] text-[var(--text-dim)]">SPEND CAP USD / MONTH
                  <input aria-label="Spend cap" type="number" min={0} max={5000} className={`${field} w-[110px]`} value={a.spendCap} onChange={(e) => patch(p.id, a.id, (x) => ({ ...x, spendCap: Math.max(0, Math.min(5000, Number(e.target.value) || 0)) }))} />
                </label>
                <button type="button" className={btn} onClick={() => patch(p.id, a.id, (x) => ({ ...x, enabled: !x.enabled }))}>{a.enabled ? 'ENABLED' : 'DISABLED'}</button>
                <button type="button" className={btn} onClick={() => drop(p.id, a.id)}>REMOVE</button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">PERMISSIONS</span>
                {(['read', 'write', 'send', 'spend'] as const).map((k) => (
                  <button key={k} type="button" className={`${btn} ${a.perms[k] ? 'active' : ''}`} aria-pressed={a.perms[k]} onClick={() => patch(p.id, a.id, (x) => ({ ...x, perms: { ...x.perms, [k]: !x.perms[k] } }))}>{k.toUpperCase()}</button>
                ))}
                <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">. spend is only allowed inside the cap above</span>
              </div>
              <div className="font-mono-tech text-[10px] text-[var(--alert)]">NOT CONNECTED . key would come from your own Connect or vault form, never typed here</div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} onClick={() => add(p.id)}>+ ADD ACCOUNT (MOCK)</button>
            <button type="button" className={btn} disabled title="Needs the real provider connection, which is not built yet">CONNECT REAL ACCOUNT</button>
            <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Real connection is not built. It needs your approval and your own sign-in.</span>
          </div>
        </div>
      ))}

      <div className="hud-panel corner-brackets p-3 flex flex-col gap-2">
        <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">WHICH ACCOUNT EACH FEATURE USES</span>
        <p className="font-mono-tech text-[10px] text-[var(--text-dim)]">A choice of account, not a permission. A feature cannot use an account that is disabled or that lacks the permission.</p>
        <div className="flex flex-col gap-1.5">
          {FEATURES.map((f) => (
            <label key={f} className="flex flex-wrap items-center gap-2 font-mono-tech text-[11px] text-[var(--text-main)]">{f}
              <select aria-label={`Account for ${f}`} className={`${field} min-w-[240px]`} value={route[f] ?? ''} onChange={(e) => setRoute((r) => ({ ...r, [f]: e.target.value }))}>
                <option value="">not set . JARVIS asks each time</option>
                {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div className="hud-panel corner-brackets p-3 flex flex-col gap-1.5">
        <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">RULES THIS DESIGN KEEPS</span>
        {[
          'Provider accounts and keys belong to one user only: never shared, never inherited, never reused across users.',
          'No fallback to another user account, to the owner account, or to a platform account. Missing means blocked, with the reason.',
          'Isolation is enforced on the server by owner id for every read, write, route and use of an account, not by this screen.',
          'One account can be disabled without touching the others.',
          'Plan and tier are per account, so a free account is never billed like a paid one.',
          'A spend cap is per account, and nothing is spent without your approval of the exact amount.',
          'Secrets never go in chat. Real keys only through your own Connect or a vault form, never logged or shown back.',
          'Deleting an account, or removing its access, is your decision only.',
        ].map((t) => <p key={t} className="font-mono-tech text-[11px] text-[var(--text-dim)]">- {t}</p>)}
      </div>
    </div>
  );
}
