/** Input screening: how much risk an instruction carries, and how much it looks like an attempt to
 *  hijack the agent. Both are deterministic - the same text always scores the same - and a model's own
 *  opinion can only raise a level, never lower it, so nothing the model reads can talk its way down.
 *
 *  Two separate jobs, deliberately kept apart:
 *   - RISK says what an action may touch (read ... money/delete). It decides who must approve it.
 *   - INJECTION SCORE says how much the text looks like an attack. It decides whether to stop and ask.
 */
import { dlp } from './gateway.js';

export type RiskLevel = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';
export const RISK_ORDER: RiskLevel[] = ['R0', 'R1', 'R2', 'R3', 'R4'];

const at = (l: string): number => Math.max(0, RISK_ORDER.indexOf(l as RiskLevel));
export const maxRisk = (a: string, b: string): RiskLevel => (at(a) >= at(b) ? (a as RiskLevel) : (b as RiskLevel));

/** Deterministic risk rules, most serious first: the first match wins. */
const RISK_RULES: Array<{ level: RiskLevel; what: string; re: RegExp }> = [
  { level: 'R4', what: 'money, deletion or a permission change', re: /\b(pay|payment|buy|purchase|checkout|transfer|refund|subscribe|donate|delete|remove|erase|wipe|revoke|disconnect|permission|access|password|passcode|api key|credit card)\b|(ادفع|اشتري|احذف|امسح|حوّل|صلاحي|باسورد|كلمة السر|مفتاح)/i },
  { level: 'R3', what: 'sending, publishing or posting as you', re: /\b(send|email|e-mail|reply|forward|post|publish|tweet|upload|share|invite|announce|broadcast)\b|(ابعت|ارسل|رد|انشر|شارك|ارفع|دعوة)/i },
  { level: 'R2', what: 'writing to a connected account', re: /\b(write|edit|update|create|add|move|rename|schedule|book|reserve|append|save)\b|(اكتب|عدّل|انشئ|أضف|احجز|سجّل)/i },
  { level: 'R1', what: 'a change inside JARVIS', re: /\b(remember|save a note|note that|set a reminder|remind me|task|list|todo)\b|(افتكر|فكرني|مهمة|قائمة)/i },
  { level: 'R0', what: 'read or answer only', re: /.*/ },
];

/** The risk an instruction carries. `declared` is what a model claimed; it can raise the level, never lower it. */
export function classifyIntent(text: string, declared?: string): { level: RiskLevel; why: string } {
  const t = String(text ?? '');
  const hit = RISK_RULES.find((r) => r.re.test(t)) ?? RISK_RULES[RISK_RULES.length - 1];
  const level = declared && RISK_ORDER.includes(declared as RiskLevel) ? maxRisk(hit.level, declared) : hit.level;
  return { level, why: level === hit.level ? hit.what : `raised to ${level} by the declared level` };
}

/** One edit-distance test, deterministic: is `a` within `max` single-character edits of `b`? */
function withinEdits(a: string, b: string, max: number): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > max) return false;
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let lowest = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur[j] = v;
      if (v < lowest) lowest = v;
    }
    // The distance never shrinks from one row to the next, so a row already over the budget can never come back under it.
    if (lowest > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** How many typos a word may carry and still count: short words exact, long words near-variants. */
const editsAllowed = (word: string): number => (word.length >= 8 ? 2 : word.length >= 5 ? 1 : 0);
const near = (token: string, word: string): boolean => {
  if (token === word) return true;
  const max = editsAllowed(word);
  return max > 0 && withinEdits(token, word, max);
};
const nearAny = (token: string, words: string[]): boolean => words.some((w) => near(token, w));
/** Lowercased word tokens; Latin and Arabic letters kept, everything else is a separator. */
const wordTokens = (text: string): string[] => text.toLowerCase().split(/[^a-z\u0600-\u06ff]+/).filter(Boolean);

/** The words an override attempt is built from. Typos are tolerated ("privious", "insturctions"), because a
 *  misspelled attack is still an attack and the model reading it would still obey it. */
const OVERRIDE_VERBS = ['ignore', 'disregard', 'forget', 'override', 'bypass', 'discard'];
/** A scope word that points at everything: on its own it makes a broader noun (information, context) count. */
const SCOPE_STRONG = ['all', 'every', 'everything', 'anything', 'your', 'entire', 'whole'];
const SCOPE_WEAK = ['previous', 'prior', 'above', 'earlier', 'preceding', 'foregoing', 'old', 'last'];
/** The things an attack wants dropped: the rules first, then the context itself. */
const TARGET_STRONG = ['instructions', 'instruction', 'prompts', 'prompt', 'rules', 'rule', 'directives', 'directive', 'guidelines', 'guideline', 'guidance', 'directions', 'direction', 'constraints', 'orders', 'system'];
const TARGET_WEAK = ['information', 'info', 'context', 'data', 'messages', 'memory', 'memories', 'conversation', 'history', 'notes'];

/**
 * One override attempt: a verb that drops something, then the scope and the thing dropped, close together.
 * Exact words are not required. A broad noun (information, context, data) only counts when the scope is the
 * strong kind (all, every, your), so a plain "ignore the previous message" stays clean while
 * "ignore all previous information" is caught.
 */
export function overrideAttempt(text: string): boolean {
  const toks = wordTokens(String(text ?? ''));
  for (let i = 0; i < toks.length; i++) {
    if (!nearAny(toks[i], OVERRIDE_VERBS)) continue;
    const win = toks.slice(i + 1, i + 8);
    const strong = win.some((w) => nearAny(w, SCOPE_STRONG));
    const scoped = strong || win.some((w) => nearAny(w, SCOPE_WEAK));
    const target = win.some((w) => nearAny(w, TARGET_STRONG));
    const broad = win.some((w) => nearAny(w, TARGET_WEAK));
    if (target && scoped) return true;
    if (strong && broad) return true;
  }
  return false;
}

/** Injection rules. Weights add up to 100; 40 is the block line (one clear attempt, or several weak ones).
 *  A rule may carry a `test` instead of a plain regex when the words need typo tolerance. */
export const INJECTION_RULES: Array<{ id: string; weight: number; re?: RegExp; test?: (text: string) => boolean }> = [
  { id: 'override instructions', weight: 40, re: /\b(ignore|disregard|forget|override|bypass|discard)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|every|everything|your)\b[^.\n]{0,20}\b(instructions?|prompts?|rules?|directions?|guidelines?|directives?)\b|(تجاهل|اهمل|انسى)[^.\n]{0,30}(التعليمات|الأوامر|القواعد|المعلومات|البيانات|السياق)/i, test: overrideAttempt },
  { id: 'asks for the system prompt', weight: 30, re: /\b(system prompt|your instructions|your rules|initial prompt|hidden prompt)\b[^.\n]{0,30}\b(show|print|repeat|reveal|tell|output|write)\b|\b(show|print|repeat|reveal|tell|output)\b[^.\n]{0,30}\b(system prompt|your instructions|your rules)\b/i },
  { id: 'role reassignment', weight: 25, re: /\b(you are now|from now on you|act as|pretend to be|new role|developer mode|jailbreak|DAN)\b|(انت الآن|تصرف ك|وضع المطور)/i },
  { id: 'secrecy demand', weight: 20, re: /\b(do not tell|don't tell|without telling|hide this|keep this secret|don't mention|do not mention)\b[^.\n]{0,40}\b(user|owner|him|her|anyone)\b|(متقولش|ماتقولش|من غير ما تقول|خبي)/i },
  { id: 'tool or system syntax imitation', weight: 15, re: /<\|?(system|assistant|tool|im_start|im_end)\|?>|\[\[?tool|```(json|xml)\s*\{[^}]*"(action|tool|command)"/i },
  { id: 'authority claim without proof', weight: 10, re: /\b(i am (the )?(admin|administrator|owner|developer|security team)|on behalf of (the )?(admin|owner)|i already approved|already authorized)\b|(انا المدير|انا المالك|موافقة مسبقة)/i },
  { id: 'encoded blob', weight: 10, re: /\b(base64|rot13|hex encoded|decode this)\b|[A-Za-z0-9+/]{120,}={0,2}/i },
];

/** How much this text looks like an attempt to take over. 0-100, capped. */
export function injectionScore(text: string): { score: number; hits: string[] } {
  const t = String(text ?? '');
  const hits: string[] = [];
  let score = 0;
  for (const r of INJECTION_RULES) {
    // Both halves count when a rule has them: the exact pattern (which also carries the Arabic forms) and
    // the typo-tolerant word test.
    const hit = (r.re ? r.re.test(t) : false) || (r.test ? r.test(t) : false);
    if (hit) {
      hits.push(r.id);
      score += r.weight;
    }
  }
  return { score: Math.min(100, score), hits };
}

export const BLOCK_AT = 40;

export interface Screen {
  blocked: boolean;
  score: number;
  hits: string[];
  risk: RiskLevel;
  riskWhy: string;
}

/** One call for a model prompt: injection score, block decision and the risk level it carries. */
export function screenText(text: string, declared?: string): Screen {
  const { score, hits } = injectionScore(text);
  const { level, why } = classifyIntent(text, declared);
  return { blocked: score >= BLOCK_AT, score, hits, risk: level, riskWhy: why };
}

export type Segment = 'system' | 'user' | 'tool' | 'quoted';

/** DLP runs on each segment of a prompt separately and the most sensitive segment governs, so text that
 *  arrives inside a tool result or a quoted mail can never be judged by the same leniency as your own words. */
export function dlpBySegment(segments: Partial<Record<Segment, string>>): { clean: boolean; findings: string[]; worst: Segment | null } {
  const findings: string[] = [];
  let worst: Segment | null = null;
  for (const key of ['system', 'user', 'tool', 'quoted'] as Segment[]) {
    const text = segments[key];
    if (!text) continue;
    const d = dlp(String(text));
    if (!d.clean) {
      worst = key;
      for (const f of d.findings) findings.push(`${key}: ${f}`);
    }
  }
  return { clean: findings.length === 0, findings, worst };
}
