/**
 * Access Center (planned): more than one account per provider, each with its own label, plan/tier,
 * permissions, spend cap and on/off switch, plus which account each feature uses.
 * This screen is not built yet: there is nothing to click, because a half-connected account manager
 * would pretend. What is real today lives in SETTINGS > PROVIDERS (keys, limits and the order).
 */
export function AccessCenter() {
  return (
    <div className="flex flex-col gap-3">
      <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
        <div className="panel-header pb-2 flex flex-wrap justify-between gap-2">
          <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">ACCESS CENTER . ACCOUNTS PER PROVIDER</span>
          <span className="font-mono-tech text-[10px] text-[var(--warn)]">PLANNED . NOT BUILT YET</span>
        </div>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          The plan: a user can have two Google accounts, two ChatGPT accounts and three Claude accounts, each free, paid or mixed.
          Every account gets its own label, plan, permissions, spend cap and on/off switch, and you choose which account each feature uses.
        </p>
        <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
          This screen is not built yet, so there is deliberately nothing to click here: no fake accounts, no pretend switches.
          What works today is real: provider keys, spend limits and the provider order live in SETTINGS &gt; PROVIDERS, and every
          connection starts from your own Connect button or a vault form. Real keys never go in chat: they are never logged or shown back.
        </p>
        <p className="font-mono-tech text-[11px] text-[var(--alert)]">
          Every account belongs to one user only. Accounts and keys are never shared or inherited between users, including the owner's:
          if your own account is missing, disabled or over its cap, the feature is blocked instead of borrowing someone else's.
        </p>
      </div>

      <div className="hud-panel corner-brackets p-3 flex flex-col gap-1.5">
        <span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">RULES THE REAL ACCESS CENTER WILL KEEP</span>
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
