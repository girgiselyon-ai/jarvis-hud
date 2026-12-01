import type { ReactNode } from 'react';

export type Risk = 'low' | 'read' | 'high' | 'medium';
const TONE: Record<Risk, string> = { low: 'text-[var(--primary)]', read: 'text-[var(--accent)]', medium: 'text-[var(--alert)]', high: 'text-[var(--danger)] font-bold' };

/**
 * One look for every approval: where it comes from, what it is, the exact payload, its hash, then the same buttons in the same order.
 * Display only. The caller owns what APPROVE sends (exact payload and hash); this card never decides, never auto-approves and never hides REJECT.
 */
export function ApprovalCard({ kind, title, age, risk = 'medium', detail, hash, busy, extra, onOpen, onApprove, onReject, approveLabel = 'APPROVE', children }: {
  kind: string; title: string; age?: string; risk?: Risk; detail?: string; hash?: string; busy?: boolean; extra?: ReactNode;
  onOpen?: () => void; onApprove: () => void; onReject: () => void; approveLabel?: string; children?: ReactNode;
}) {
  return (
    <div className="border border-[rgba(var(--primary-rgb),0.22)] rounded-lg p-2 font-mono-tech text-[10px] flex flex-col gap-1" data-approval-card>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate"><b className={TONE[risk]}>{kind}</b> <b className="text-[var(--text-main)]">{title}</b></span>
        {age && <span className="text-[var(--text-dim)] shrink-0">{age}</span>}
      </div>
      {detail && <span className="text-[var(--text-dim)] break-words">{detail}</span>}
      {children}
      {hash && <span className="text-[var(--text-dim)]">hash {hash.slice(0, 12)} . exactly this and nothing else{risk === 'high' ? ' . HIGH RISK: read all of it first' : ''}</span>}
      <div className="flex flex-wrap items-center gap-1.5">
        {onOpen && <button type="button" className="hud-btn px-2 py-0.5" onClick={onOpen}>OPEN</button>}
        <button type="button" disabled={busy} className="hud-btn px-2 py-0.5" onClick={onApprove}>{approveLabel}</button>
        <button type="button" disabled={busy} className="hud-btn px-2 py-0.5" onClick={onReject}>REJECT</button>
        {extra}
      </div>
    </div>
  );
}
