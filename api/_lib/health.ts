/** Provider health from the audit trail: what actually happened in the last 24 hours.
 *  A call refused because of a budget limit is NOT a failure - it is the limit doing its job - so the two are
 *  counted separately, from the machine-readable `code` the refusal wrote, never from matching error text. */
type Doc = Record<string, any>;

export const OK_TYPES = ['dispatch_ok', 'dispatch_mock', 'credential_verified', 'mock_reply'];
export const FAIL_TYPES = ['dispatch_failed', 'dispatch_aborted', 'brain_fallback', 'credential_verification_failed'];

/** Codes that mean "the limit stopped this on purpose". */
export const BUDGET_CODES = ['budget_exhausted', 'budget_busy', 'monthly_limit_zero', 'limit_exhausted', 'daily_limit'];

export const isBudgetBlock = (row: Doc | null | undefined): boolean => BUDGET_CODES.includes(String(row?.code ?? ''));

export interface Health {
  lastSeen: string | null;
  lastOk: string | null;
  lastError: { at: string; detail: string } | null;
  ok24h: number;
  fail24h: number;
  blocked24h: number;
}

export function healthOfRows(rows: Doc[], id: string, since: number): Health {
  const mine = rows.filter((a) => a && a.target === id);
  const lastOk = mine.find((a) => OK_TYPES.includes(a.type));
  const lastErr = mine.find((a) => FAIL_TYPES.includes(a.type) && !isBudgetBlock(a));
  const recent = mine.filter((a) => new Date(a.at).getTime() >= since);
  return {
    lastSeen: mine[0]?.at ?? null,
    lastOk: lastOk?.at ?? null,
    lastError: lastErr ? { at: lastErr.at, detail: String(lastErr.detail ?? '') } : null,
    ok24h: recent.filter((a) => OK_TYPES.includes(a.type)).length,
    fail24h: recent.filter((a) => FAIL_TYPES.includes(a.type) && !isBudgetBlock(a)).length,
    blocked24h: recent.filter((a) => isBudgetBlock(a) || a.type === 'dispatch_denied' && a.code === 'budget_exhausted').length,
  };
}
