/**
 * Conflict detection between memory entries. Deterministic and explainable: no model call, so the same two
 * entries always give the same answer, and every flag carries the reason in plain words.
 *
 * It flags only what it can show: opposite feelings about the same thing, a flipped negation, a different
 * number, or a different value in an otherwise identical statement. It never blocks a save; it reports, so
 * the owner decides.
 */
import { trustOf, type MemoryTrust } from './memory.js';

type Doc = Record<string, any>;

export interface Conflict { withId: string; text: string; why: string; trust: MemoryTrust }

const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'my', 'his', 'her', 'it', 'its', 'that', 'this', 'with', 'as', 'by', 'from', 'about', 'i', 'he', 'she', 'they', 'we', 'you']);
const NEG = new Set(['not', 'no', 'never', 'none', 'cannot', 'cant', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'without', 'dislikes', 'hates', 'stopped', 'avoid', 'avoids']);
const VERB = new Set(['prefers', 'prefer', 'likes', 'like', 'wants', 'want', 'uses', 'use', 'lives', 'live', 'works', 'work', 'takes', 'take', 'drinks', 'drink', 'eats', 'eat', 'keeps', 'keep', 'sleeps', 'sleep', 'reads', 'read', 'drives', 'drive', 'studies', 'study', 'speaks', 'speak', 'plays', 'play']);

/** Words that state a feeling FOR something (first person and the third person the learner writes). */
const FEEL_POS = new Set(['love', 'loves', 'loved', 'like', 'likes', 'liked', 'enjoy', 'enjoys', 'enjoyed', 'adore', 'adores', 'prefer', 'prefers', 'preferred', 'favor', 'favors', 'favour', 'favours', 'want', 'wants', 'crave', 'craves', 'يحب', 'تحب', 'بيحب', 'بتحب', 'بحب', 'احب', 'أحب', 'حبيت', 'بفضل', 'افضل', 'أفضل', 'بيعجبني', 'بتعجبني', 'عاجبني', 'عايز', 'عاوز']);
/** Words that state a feeling AGAINST it. */
const FEEL_NEG = new Set(['hate', 'hates', 'hated', 'dislike', 'dislikes', 'disliked', 'loathe', 'loathes', 'avoid', 'avoids', 'avoided', 'يكره', 'تكره', 'بيكره', 'بتكره', 'بكره', 'اكره', 'أكره', 'كرهت', 'مش', 'بضيق', 'بطلت']);
/** Extra words that only ever get in the way of naming the subject of a sentence. */
const SUBJECT_STOP = new Set([...STOP, ...NEG, 'do', 'does', 'did', 'have', 'has', 'had', 'really', 'very', 'just', 'also', 'too', 'always', 'usually', 'often', 'sometimes', 'still', 'even', 'anymore', 'any', 'more', 'much', 'من', 'في', 'على', 'عن', 'مع', 'غير', 'الى', 'إلى', 'او', 'أو', 'هو', 'هي', 'انا', 'أنا', 'دايما', 'دائما', 'جدا', 'جداً', 'كمان', 'كتير', 'قوي', 'بقي', 'بس']);

/** How many typos a word may carry and still be the same word: long words are tolerant, short ones are not. */
const editsAllowed = (word: string): number => (word.length >= 8 ? 2 : word.length >= 5 ? 1 : 0);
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
    if (lowest > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
/** The same word, or a misspelling of it: "coffe" is "coffee" to a person reading the two entries side by side. */
const nearWord = (a: string, b: string): boolean => a === b || (editsAllowed(b) > 0 && withinEdits(a, b, editsAllowed(b)));

const words = (text: unknown): string[] =>
  String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean);

const tokens = (text: unknown): Set<string> => {
  const out = new Set<string>();
  for (const w of words(text)) {
    if (STOP.has(w)) continue;
    out.add(w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  }
  return out;
};

const numbers = (text: unknown): Set<string> => new Set(words(text).filter((w) => /^\d+([.,]\d+)?$/.test(w)).map((w) => w.replace(',', '')));
const negated = (text: unknown): boolean => words(text).some((w) => NEG.has(w));

/** 1 for a feeling for the subject, -1 for a feeling against it, 0 for neither. A negator beside a positive word
 *  flips it, so "I do not like coffee" reads as against it, exactly like "I hate coffee". */
export function sentiment(text: unknown): 1 | -1 | 0 {
  const ws = words(text);
  if (ws.some((w) => FEEL_NEG.has(w))) return -1;
  if (ws.some((w) => FEEL_POS.has(w))) return ws.some((w) => NEG.has(w) || w === 'not' || w === 'no' || w === 'never') ? -1 : 1;
  return 0;
}

/** The thing a feeling is about: what is left once the pronouns, the stopwords and the feeling itself are gone. */
export function subjectOf(text: unknown): string[] {
  return words(text)
    .filter((w) => w.length > 1 && !SUBJECT_STOP.has(w) && !FEEL_POS.has(w) && !FEEL_NEG.has(w) && !/^\d+([.,]\d+)?$/.test(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}

/** Two statements are about the same thing when their subject words pair up one to one, misspellings allowed. */
function sameSubject(a: string[], b: string[]): boolean {
  if (!a.length || !b.length || a.length !== b.length) return false;
  return a.every((x) => b.some((y) => nearWord(x, y)));
}

/** Opposite feelings about the same thing: "hates coffee" against "loves coffee". No word of one appears in the
 *  other, so no word overlap can see it; the subject plus the sign is what makes it a contradiction. */
function oppositeFeeling(a: Doc, b: Doc): string | null {
  const sa = sentiment(a.text);
  const sb = sentiment(b.text);
  if (!sa || !sb || sa === sb) return null;
  const suba = subjectOf(a.text);
  const subb = subjectOf(b.text);
  if (!sameSubject(suba, subb)) return null;
  return `opposite feelings about the same thing (${suba.join(' ')}): one is for it, the other is against it`;
}
/** The value a statement gives after its verb: "prefers tea" gives [tea]. Used to compare like with like. */
function valueAfterVerb(text: unknown): { verbs: Set<string>; values: Set<string> } {
  const ws = words(text);
  const at = ws.findIndex((w) => VERB.has(w));
  if (at < 0) return { verbs: new Set(), values: new Set() };
  const verbs = new Set<string>();
  const values = new Set<string>();
  ws.forEach((w, i) => { if (VERB.has(w)) verbs.add(w); else if (i > at && !STOP.has(w) && !NEG.has(w) && !/^\d+([.,]\d+)?$/.test(w)) values.add(w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w); });
  return { verbs, values };
}

const only = (a: Set<string>, b: Set<string>): string[] => [...a].filter((x) => !b.has(x));
const overlap = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n / Math.min(a.size, b.size);
};

/** Why two entries are in tension, or null when they are not. Same category is required: different categories
 *  are different kinds of statement, not a contradiction. */
export function conflictBetween(a: Doc, b: Doc): string | null {
  if (String(a._id ?? a.id ?? '') && String(a._id ?? a.id ?? '') === String(b._id ?? b.id ?? '')) return null;
  // Opposite feelings are the same contradiction whatever label the two entries were filed under, so this runs
  // before the category gate.
  const feeling = oppositeFeeling(a, b);
  if (feeling) return feeling;
  if (String(a.category ?? '') !== String(b.category ?? '')) return null;
  const ta = tokens(a.text);
  const tb = tokens(b.text);
  if (overlap(ta, tb) >= 0.6) {
    if (negated(a.text) !== negated(b.text)) return 'one says not, the other says it is so';
    const na = numbers(a.text);
    const nb = numbers(b.text);
    if (na.size && nb.size && [...na].sort().join() !== [...nb].sort().join()) return `different numbers: ${[...na].join(', ')} against ${[...nb].join(', ')}`;
  }
  // The same verb with a different value: "prefers tea" against "prefers coffee". A different verb is a
  //  different statement, not a contradiction, so it needs one verb in common.
  const va = valueAfterVerb(a.text);
  const vb = valueAfterVerb(b.text);
  const commonVerb = [...va.verbs].some((v) => vb.verbs.has(v));
  if (commonVerb && va.values.size && vb.values.size && ![...va.values].some((v) => vb.values.has(v))) {
    return `a different value in the same statement: ${[...va.values].join(' ')} against ${[...vb.values].join(' ')}`;
  }
  return null;
}

/** Every existing entry the candidate is in tension with. `rows` is every stored entry. */
export function findConflicts(rows: Doc[], candidate: Doc): Conflict[] {
  const out: Conflict[] = [];
  for (const row of rows) {
    const why = conflictBetween(row, candidate);
    if (why) out.push({ withId: String(row._id ?? row.id ?? ''), text: String(row.text ?? ''), why, trust: trustOf(row) });
  }
  return out;
}

/** One plain line per conflict, for the panel and the report. */
export const conflictLine = (c: Conflict): string => `IN TENSION WITH "${c.text}": ${c.why}`;
