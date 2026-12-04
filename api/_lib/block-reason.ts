/** Why a provider cannot run right now, written out in one sentence for the network screen.
 *
 *  The gateway refuses a call with a short reason; the screen used to show only a state tag
 *  ("NO KEY", "OFF") and left the owner to guess. This module is the same decision order as
 *  `dispatch`, minus the parts that depend on one request (model choice, DLP, approval), so the
 *  sentence on screen and the refusal from the gateway cannot disagree about the provider itself.
 */
import { ADAPTERS } from './gateway.js';
import { FREE_PRICING_KNOWN } from './provider-records.js';

type Doc = Record<string, any>;

export interface BlockInput {
  provider: string;
  credential: Doc | null;
  policy: Doc | null;
  global: Doc | null;
  /** What this provider has committed this month, in dollars. */
  spentMonth?: number;
  /** What it has spent today, in dollars (alert threshold only, never a block). */
  spentDay?: number;
}

const num = (v: unknown, d: number): number => (Number.isFinite(Number(v)) ? Number(v) : d);

/** '' when the provider can run, otherwise one sentence saying what is missing or what stops it. */
export function providerBlockReason(input: BlockInput): string {
  const { provider } = input;
  const gl = input.global ?? {};
  const pol = input.policy ?? {};
  const cred = input.credential;
  const ad = ADAPTERS[provider];
  const limit = num(pol.monthlySpendLimitUsd, 0);
  const spent = num(input.spentMonth, 0);
  if (gl.killSwitch?.active) return 'The kill switch is on, so nothing is sent anywhere. Turn it off in NETWORK when you want calls to resume.';
  if (gl.networkEnabled !== true) return 'The network is off. Turn it on in NETWORK before any provider can be called.';
  if (!cred) return `No ${provider} key is saved. Add one in KEYS and LIMITS.`;
  if (cred.status === 'failed') return `The saved ${provider} key failed its last check${cred.verifyNote ? `: ${cred.verifyNote}` : ''}. Replace it in KEYS and LIMITS.`;
  if (!ad || ad.kind === 'none') return `${provider} is not a chat model, so it cannot answer as the brain.`;
  if (!pol.enabled) return `${provider} is turned off for this provider. Switch it on when you want it used.`;
  if (!pol.privacyPolicyAccepted) return `${provider} has not had its privacy policy reviewed yet. Open it in KEYS and LIMITS and accept it once.`;
  if (limit <= 0) return `${provider} has a monthly limit of $0, so every paid call is refused. Set a monthly limit in KEYS and LIMITS.`;
  if (spent >= limit) return `${provider} has used $${spent.toFixed(4)} of its $${limit.toFixed(2)} monthly limit. Raise the limit or wait for the month to roll over.`;
  const pricing = pol.pricingKnown === true || (pol.pricingKnown === undefined && FREE_PRICING_KNOWN.has(provider));
  if (!pricing && gl.paidExecutionRequiresApproval !== false) return `${provider} has no stored price, so each call waits for your approval before it runs.`;
  return '';
}

/** True when the sentence above is about money rather than configuration. */
export const isBudgetBlock = (reason: string): boolean => /monthly limit|\$0, so every paid call/.test(reason);
