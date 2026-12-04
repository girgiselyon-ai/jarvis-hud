import type { ReactNode } from 'react';

export type Risk = 'low' | 'read' | 'high' | 'medium';
const TONE: Record<Risk, string> = { low: 'text-[var(--primary)]', read: 'text-[var(--accent)]', medium: 'text-[var(--alert)]', high: 'text-[var(--danger)] font-bold' };

/** One readable row on the card: the chain that will run, why it needs the owner, what the owner is deciding. */
export type ApprovalFact = { label: string; value: string };

/**
 * One look for every approval: where it comes from, what it is, the exact payload, its hash, then the same buttons in the same order.
 * Display only. The caller owns what APPROVE sends (exact payload and hash); this card never decides, never auto-approves and never hides REJECT.
 * The cost, the facts and the hash ARE the decision, so they are set larger and at the readable contrast level
 * (--text-soft), never in the dim footnote colour.
 */
export function ApprovalCard({ kind, title, age, risk = 'medium', amount, amountNote, facts, decision, detail, hash, busy, extra, onOpen, onApprove, onReject, approveLabel = 'APPROVE', children }: {
  kind: string; title: string; age?: string; risk?: Risk;
  /** The money this approval commits, already formatted (e.g. "$0.0336"): the largest line on the card. */
  amount?: string;
  /** What that money is: the unit, and whether it is an estimate. */
  amountNote?: string;
  /** Readable rows, in the order they matter: CHAIN, WHY, YOUR DECISION. */
  facts?: ApprovalFact[];
  /** What the owner already decided, when the card is shown after the fact. */
  decision?: { verdict: string; by: string; at?: string; reason?: string };
  detail?: string; hash?: string; busy?: boolean; extra?: ReactNode;
  onOpen?: () => void; onApprove: () => void; onReject: () => void; approveLabel?: string; children?: ReactNode;
}) {
  return (
    <div className="border border-[rgba(var(--primary-rgb),0.28)] rounded-lg p-2.5 font-mono-tech text-[11px] flex flex-col gap-1.5" data-approval-card>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate"><b className={TONE[risk]}>{kind}</b> <b className="text-[var(--text-main)]">{title}</b></span>
        {age && <span className="text-[10px] text-[var(--text-soft)] shrink-0">{age}</span>}
      </div>
      {amount && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-orbitron text-[15px] font-bold leading-tight text-[var(--text-main)]">{amount}</span>
          <span className="text-[10px] text-[var(--text-soft)]">{amountNote ?? 'cost of this approval'}</span>
        </div>
      )}
      {!!facts?.length && (
        <div className="flex flex-col gap-0.5">
          {facts.map((f) => (
            <div key={f.label} className="flex flex-wrap gap-x-1.5 leading-snug">
              <span className="shrink-0 tracking-widest text-[var(--primary)]">{f.label}</span>
              <span className="text-[var(--text-main)] break-words">{f.value}</span>
            </div>
          ))}
        </div>
      )}
      {decision && (
        <div className="flex flex-wrap gap-x-1.5 leading-snug">
          <span className="shrink-0 tracking-widest text-[var(--primary)]">DECIDED</span>
          <span className="text-[var(--text-main)] break-words">{decision.verdict} by {decision.by}{decision.at ? ` . ${decision.at}` : ''}{decision.reason ? ` . because ${decision.reason}` : ''}</span>
        </div>
      )}
      {detail && <span className="text-[var(--text-soft)] break-words leading-snug">{detail}</span>}
      {children}
      {hash && <span className="text-[10px] text-[var(--text-soft)] break-all leading-snug">hash {hash.slice(0, 12)} . exactly this and nothing else{risk === 'high' ? ' . HIGH RISK: read all of it first' : ''}</span>}
      <div className="flex flex-wrap items-center gap-1.5">
        {onOpen && <button type="button" className="hud-btn px-2 py-0.5" onClick={onOpen}>OPEN</button>}
        <button type="button" disabled={busy} className="hud-btn px-2 py-0.5" onClick={onApprove}>{approveLabel}</button>
        <button type="button" disabled={busy} className="hud-btn px-2 py-0.5" onClick={onReject}>REJECT</button>
        {extra}
      </div>
    </div>
  );
}
