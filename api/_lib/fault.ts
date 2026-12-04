/** Fault classification: what went wrong with a provider call, and whether trying again could help.
 *  The point is bounded self-healing - a rate limit or a dropped connection gets a small number of retries
 *  with the 369 backoff, and everything else stops immediately with a written code instead of a raw message. */
type Doc = Record<string, any>;

export type FaultCode = 'aborted' | 'rate_limit' | 'auth' | 'timeout' | 'network' | 'server' | 'bad_request' | 'unknown';

export interface Fault {
  code: FaultCode;
  /** True only when the same request, unchanged, could plausibly succeed on a later attempt. */
  retryable: boolean;
  /** What the provider asked us to wait, when it said so. */
  retryAfterMs: number | null;
  message: string;
}

/** 3, 6, 9 seconds: the 369 rhythm, and never more than three attempts in total. */
export const RETRY_BACKOFF_MS = [3000, 6000, 9000];
export const MAX_ATTEMPTS = 3;

export const backoffMs = (attempt: number): number => RETRY_BACKOFF_MS[Math.max(0, Math.min(RETRY_BACKOFF_MS.length - 1, attempt - 1))];

const statusOf = (message: string): number | null => {
  const m = message.match(/\b(?:returned|status|HTTP)\s*(\d{3})\b/i) ?? message.match(/^\s*(\d{3})\s/);
  return m ? Number(m[1]) : null;
};

export function classifyFault(err: unknown): Fault {
  const anyErr = err as Doc | null;
  const message = String(anyErr?.message ?? anyErr ?? '').slice(0, 200);
  if (anyErr?.name === 'AbortError' || /aborted/i.test(message)) return { code: 'aborted', retryable: false, retryAfterMs: null, message };
  const status = statusOf(message);
  const retryAfter = Number(anyErr?.retryAfterMs);
  const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
  if (status === 429 || /rate limit|too many requests/i.test(message)) return { code: 'rate_limit', retryable: true, retryAfterMs, message };
  if (status === 401 || status === 403 || /unauthor|invalid api key|forbidden/i.test(message)) return { code: 'auth', retryable: false, retryAfterMs: null, message };
  if (status !== null && status >= 500) return { code: 'server', retryable: true, retryAfterMs, message };
  if (status !== null && status >= 400) return { code: 'bad_request', retryable: false, retryAfterMs: null, message };
  if (/timed? ?out|timeout|ETIMEDOUT/i.test(message)) return { code: 'timeout', retryable: true, retryAfterMs: null, message };
  if (/fetch failed|network|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(message)) return { code: 'network', retryable: true, retryAfterMs: null, message };
  return { code: 'unknown', retryable: false, retryAfterMs: null, message };
}

export interface RetryOutcome<T> {
  ok: boolean;
  value?: T;
  fault: Fault;
  attempts: number;
  /** Every attempt's fault code, so the audit shows what actually happened rather than only the last try. */
  trail: FaultCode[];
}

/** Run `fn` with at most `maxAttempts` tries, only while the fault is retryable. `wait` is injectable so a test
 *  does not sleep, and `shouldStop` lets a kill switch end the loop immediately. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: { maxAttempts?: number; wait?: (ms: number) => Promise<void>; shouldStop?: () => Promise<boolean> | boolean; onAttempt?: (fault: Fault, attempt: number) => Promise<void> | void } = {},
): Promise<RetryOutcome<T>> {
  const max = Math.max(1, opts.maxAttempts ?? MAX_ATTEMPTS);
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const trail: FaultCode[] = [];
  let fault: Fault = { code: 'unknown', retryable: false, retryAfterMs: null, message: '' };
  for (let attempt = 1; attempt <= max; attempt += 1) {
    try {
      const value = await fn(attempt);
      return { ok: true, value, fault, attempts: attempt, trail };
    } catch (e) {
      fault = classifyFault(e);
      trail.push(fault.code);
      if (opts.onAttempt) await opts.onAttempt(fault, attempt);
      if (!fault.retryable || attempt === max) break;
      if (opts.shouldStop && (await opts.shouldStop())) break;
      await wait(fault.retryAfterMs && fault.retryAfterMs > 0 ? Math.min(fault.retryAfterMs, 15000) : backoffMs(attempt));
    }
  }
  return { ok: false, fault, attempts: trail.length, trail };
}
