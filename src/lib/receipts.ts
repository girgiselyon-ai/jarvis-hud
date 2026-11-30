/**
 * Action receipts: the app, not the model's prose, says what happened.
 * A receipt carries its own id and one of the states below, so a chat line can
 * never claim an action succeeded before something confirmed it.
 * Pure module: no imports, no browser globals beyond a counter.
 */
export type ReceiptState =
  | 'PROPOSED'
  | 'WAITING APPROVAL'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'UNKNOWN';

export interface Receipt {
  id: string;
  action: string;
  state: ReceiptState;
  detail?: string;
}

let seq = 0;

/** A short, unique-enough id for one action: EXEC-<time36>-<n>. */
export function newReceiptId(now: number = Date.now()): string {
  seq += 1;
  return `EXEC-${now.toString(36)}-${seq.toString(36)}`;
}

/** Map a tool outcome to a receipt state. Only a confirmed result may read as success. */
export function fromOutcome(outcome: { status: string }): ReceiptState {
  if (outcome.status === 'executed') return 'SUCCEEDED';
  if (outcome.status === 'failed') return 'FAILED';
  if (outcome.status === 'awaiting_confirmation') return 'WAITING APPROVAL';
  return 'UNKNOWN';
}

/** Only a SUCCEEDED receipt lets anything claim the action happened. */
export function canClaimDone(state: ReceiptState): boolean {
  return state === 'SUCCEEDED';
}

/** One terminal line: EXEC: OPEN FILE · SUCCEEDED · EXEC-… · detail */
export function receiptLine(r: Receipt): string {
  const head = `EXEC: ${r.action.toUpperCase()} · ${r.state} · ${r.id}`;
  return r.detail ? `${head} · ${r.detail}` : head;
}
