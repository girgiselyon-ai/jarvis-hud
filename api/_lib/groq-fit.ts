/**
 * Keep one Groq request inside the model's per-request token allowance.
 *
 * Groq's free plan enforces a per-minute token allowance per organization, and a single request larger than
 * that allowance is refused with 413 "Request too large" before the model ever sees it. The chat path sends a
 * system block, the turn history and the full tool schema set: measured on 2026-12-05, a two-word turn was
 * 51,885 bytes (39,766 of them tool declarations), about 13,000 tokens against a documented 8,000 TPM for
 * openai/gpt-oss-20b. Every Groq fallback therefore failed with 413, even for a two-word prompt.
 *
 * The fix is to fit the request rather than to pick a bigger model: every model this app can reach on the
 * free plan is 8K TPM or less, so no model choice can carry the 56 tool declarations.
 */

/** Documented tokens-per-minute per model, from console.groq.com/docs/rate-limits, read 2026-12-05.
 *  Rate limits are per organization, so a request that alone exceeds TPM can never be served. */
export const GROQ_TPM: Record<string, number> = {
  'openai/gpt-oss-20b': 8000,
  'openai/gpt-oss-120b': 8000,
  'qwen/qwen3.8-27b': 8000,
  'openai/gpt-oss-safeguard-20b': 2000,
};
export const GROQ_TPM_DEFAULT = 8000;

/** Send at most this share of the allowance. chars/4 is an estimate, and a request that lands exactly on the
 *  limit is refused, so a quarter of the allowance stays unused. */
export const GROQ_FIT_RATIO = 0.75;

/** Rough token count for a payload. Deliberately conservative for English and JSON: 4 characters per token. */
export const approxTokens = (s: string): number => Math.ceil(s.length / 4);

export interface GroqMessage {
  role: string;
  content: string;
}

export interface FittedGroq {
  messages: GroqMessage[];
  tools: unknown[];
  maxTokens: number;
  /** What had to be given up to fit, in the order it was given up. Empty when the request fitted as it was. */
  dropped: string[];
  /** The allowance this request was fitted to, in tokens. */
  limit: number;
  /** The estimated size of the request that came out, in tokens, including the output allowance. */
  tokens: number;
}

/**
 * Fit a request to the model's allowance, giving up the least important thing first:
 *   1. the tool declarations, which are two thirds of the payload and the reason the request is too large;
 *   2. the oldest turns, keeping the system block and the latest exchange;
 *   3. the tail of the system block, if the system block alone is over.
 * Nothing else about the turn changes: the same messages, the same output allowance.
 */
export function fitGroqBody(opts: { model: string; system: string; history: GroqMessage[]; tools: unknown[]; maxTokens: number }): FittedGroq {
  const limit = Math.floor((GROQ_TPM[opts.model] ?? GROQ_TPM_DEFAULT) * GROQ_FIT_RATIO);
  const dropped: string[] = [];
  const cost = (messages: GroqMessage[], tools: unknown[]): number =>
    approxTokens(JSON.stringify(messages)) + (tools.length ? approxTokens(JSON.stringify(tools)) : 0) + opts.maxTokens;

  let messages: GroqMessage[] = [{ role: 'system', content: opts.system }, ...opts.history];
  let tools: unknown[] = opts.tools;

  if (cost(messages, tools) > limit) {
    tools = [];
    dropped.push('tool declarations');
  }
  // Oldest turns go first; the system block and the newest message always stay.
  let trimmedHistory = false;
  while (cost(messages, tools) > limit && messages.length > 2) {
    messages.splice(1, 1);
    trimmedHistory = true;
  }
  if (trimmedHistory) dropped.push('older turns');

  if (cost(messages, tools) > limit) {
    // The system block alone is over the allowance: keep its head, which carries the rules, and drop the tail.
    const over = cost(messages, tools) - limit;
    const keep = Math.max(0, messages[0].content.length - over * 4 - 200);
    messages = [{ role: 'system', content: messages[0].content.slice(0, keep) }, ...messages.slice(1)];
    dropped.push('part of the system block');
  }

  return { messages, tools, maxTokens: opts.maxTokens, dropped, limit, tokens: cost(messages, tools) };
}
