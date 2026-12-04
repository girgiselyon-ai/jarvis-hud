/**
 * Conflict detection between memory entries. Deterministic and explainable: no model call in here, so the same two
 * entries always give the same answer, and every flag carries the reason in plain words.
 *
 * Twelve kinds of contradiction are decided by code alone: opposite feelings, a flipped negation, a different
 * number, a different time, a different frequency, a possession said to be gone, an allergy against eating it,
 * open against closed, a different place, a different name or person, a different value after the same verb, and
 * two different answers about the same thing.
 *
 * What code cannot settle - two entries about the same subject with no decidable kind between them - is returned
 * as AMBIGUOUS rather than guessed at. The chat model, already answering on the free chain, reads those two texts
 * and decides; the code floor stays the only thing that flags on its own, and nothing is ever paid for.
 *
 * It never blocks a save; it reports, so the owner decides.
 */
import { trustOf, type MemoryTrust } from './memory.js';

type Doc = Record<string, any>;

export interface Conflict { withId: string; text: string; why: string; trust: MemoryTrust }
/** Two entries about the same subject that code cannot call either way, for the model to judge. */
export interface Candidate { withId: string; text: string; subject: string }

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
  String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, ' ').split(' ').filter(Boolean);

const stem = (w: string): string => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

const tokens = (text: unknown): Set<string> => {
  const out = new Set<string>();
  for (const w of words(text)) {
    if (STOP.has(w)) continue;
    out.add(stem(w));
  }
  return out;
};

const numbers = (text: unknown): Set<string> => new Set(words(text).filter((w) => /^\d+([.,]\d+)?$/.test(w)).map((w) => w.replace(',', '')));
const negated = (text: unknown): boolean => words(text).some((w) => NEG.has(w));

const WEEKDAY = new Set(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'الحد', 'الاتنين', 'الثلاثاء', 'الاربع', 'الخميس', 'الجمعة', 'السبت']);
const MONTH = new Set(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر']);
/** Day and clock words: what makes "the meeting is on Monday" and "the meeting is on Tuesday" different. */
const timeWords = (text: unknown): Set<string> =>
  new Set(words(text).filter((w) => WEEKDAY.has(w) || MONTH.has(w) || /^\d{1,2}:\d{2}$/.test(w) || /^\d{1,2}(am|pm)$/.test(w) || ['today', 'tomorrow', 'tonight', 'morning', 'evening', 'afternoon', 'night', 'النهاردة', 'بكرة', 'الصبح', 'بالليل'].includes(w)));

const FREQ = new Set(['daily', 'weekly', 'monthly', 'yearly', 'annually', 'always', 'never', 'rarely', 'sometimes', 'often', 'every', 'كل', 'يوميا', 'اسبوعيا', 'شهريا', 'دايما', 'أبدا', 'احيانا']);
const frequency = (text: unknown): Set<string> => new Set(words(text).filter((w) => FREQ.has(w)));

const LOSS = new Set(['sold', 'gave', 'gaveaway', 'lost', 'quit', 'dropped', 'بعت', 'بطلت', 'خلص']);
const lost = (text: unknown): boolean => {
  const ws = words(text);
  return ws.some((w) => LOSS.has(w)) || ws.join(' ').includes('no longer') || ws.join(' ').includes('got rid');
};
const HAS = new Set(['has', 'have', 'owns', 'own', 'keeps', 'keep', 'عندي', 'عنده']);
const hasSomething = (text: unknown): boolean => words(text).some((w) => HAS.has(w));

const ALLERGY = new Set(['allergic', 'allergy', 'intolerant', 'حساسية', 'بتعب', 'بمرض']);
const EAT = new Set(['eats', 'eat', 'drinks', 'drink', 'takes', 'take', 'اكل', 'بشرب', 'بيشرب']);
const allergyWord = (text: unknown): boolean => words(text).some((w) => ALLERGY.has(w));
const eatsWord = (text: unknown): boolean => words(text).some((w) => EAT.has(w));

const PLACE_VERB = new Set(['lives', 'live', 'moved', 'moves', 'based', 'relocated', 'ساكن', 'عايش', 'انتقل']);
const placeVerbs = (text: unknown): boolean => words(text).some((w) => PLACE_VERB.has(w));

const NAME_VERB = new Set(['called', 'named', 'اسمها', 'اسمه', 'اسم']);
const nameVerbs = (text: unknown): boolean => words(text).some((w) => NAME_VERB.has(w));

const OPEN_WORDS = new Set(['open', 'opens', 'opening', 'مفتوح', 'بيفتح']);
const CLOSED_WORDS = new Set(['closed', 'closes', 'shut', 'مقفول', 'بيقفل']);
const openState = (text: unknown): 1 | -1 | 0 => {
  const ws = words(text);
  if (ws.some((w) => CLOSED_WORDS.has(w))) return -1;
  if (ws.some((w) => OPEN_WORDS.has(w))) return 1;
  return 0;
};

/** A statement about the past ("I used to", "previously", "before") describes a change over time, not a
 *  contradiction with what is true now, so it is never flagged against a present-tense entry. */
const pastMarked = (text: unknown): boolean => {
  const s = words(text).join(' ');
  return ['used to', 'previously', 'in the past', 'no longer', 'before i', 'زمان', 'قبل كده'].some((m) => s.includes(m));
};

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
    .map(stem);
}

/** Two statements are about the same thing when their subject words pair up one to one, misspellings allowed. */
function sameSubject(a: string[], b: string[]): boolean {
  if (!a.length || !b.length || a.length !== b.length) return false;
  return a.every((x) => b.some((y) => nearWord(x, y)));
}

/** Looser relation for the other kinds: at least one subject word in common (misspellings allowed) and most of the
 *  smaller side shared, so "the flat rent" and "flat rent is due" stay related while "prefers tea" and "lives in
 *  Suez" do not. */
function related(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  let shared = 0;
  for (const x of a) if (b.some((y) => nearWord(x, y))) shared += 1;
  return shared >= 1 && shared / Math.min(a.length, b.length) >= 0.5;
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
  ws.forEach((w, i) => { if (VERB.has(w)) verbs.add(w); else if (i > at && !STOP.has(w) && !NEG.has(w) && !/^\d+([.,]\d+)?$/.test(w)) values.add(stem(w)); });
  return { verbs, values };
}

const overlap = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n += 1;
  return n / Math.min(a.size, b.size);
};

const disjoint = (a: Set<string>, b: Set<string>): boolean => a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

/** The content words left once the stopwords, the negators, the numbers and the verbs of a given kind are gone: what
 *  a statement actually says about its subject. */
const contentWords = (text: unknown, drop: Set<string>): Set<string> =>
  new Set(words(text).filter((w) => !STOP.has(w) && !NEG.has(w) && !drop.has(w) && !/^\d+([.,]\d+)?$/.test(w)).map(stem));

/** Each side says something the other does not: the shape of "Lucy" against "Max", or "Suez" against "Cairo".
 *  A pure elaboration (one side adds a word the other lacks, nothing unique the other way) is not this. */
const differing = (a: Set<string>, b: Set<string>): { onlyA: string[]; onlyB: string[] } | null => {
  const onlyA = [...a].filter((x) => !b.has(x));
  const onlyB = [...b].filter((x) => !a.has(x));
  return onlyA.length && onlyB.length ? { onlyA, onlyB } : null;
};

/** Why two entries are in tension, or null when they are not. Same category is required for the word-overlap
 *  kinds: different categories are different kinds of statement, not a contradiction. */
export function conflictBetween(a: Doc, b: Doc): string | null {
  if (String(a._id ?? a.id ?? '') && String(a._id ?? a.id ?? '') === String(b._id ?? b.id ?? '')) return null;
  // Opposite feelings are the same contradiction whatever label the two entries were filed under, so this runs
  // before the category gate.
  const feeling = oppositeFeeling(a, b);
  if (feeling) return feeling;
  if (String(a.category ?? '') !== String(b.category ?? '')) return null;
  // A past-tense account of how something used to be is a change, not a contradiction.
  if (pastMarked(a.text) !== pastMarked(b.text)) return null;

  const ta = tokens(a.text);
  const tb = tokens(b.text);
  const suba = subjectOf(a.text);
  const subb = subjectOf(b.text);
  const near = related(suba, subb);
  const shared = overlap(ta, tb);

  // 1. A flipped negation.
  if (shared >= 0.6 && negated(a.text) !== negated(b.text)) return 'one says not, the other says it is so';
  // 2. A different number.
  const na = numbers(a.text);
  const nb = numbers(b.text);
  if (shared >= 0.6 && na.size && nb.size && [...na].sort().join() !== [...nb].sort().join()) return `different numbers: ${[...na].join(', ')} against ${[...nb].join(', ')}`;
  // 3. A different time or day.
  const da = timeWords(a.text);
  const db = timeWords(b.text);
  if (near && disjoint(da, db) && (da.size || db.size)) return `a different time for the same thing: ${[...da].join(' ') || 'none given'} against ${[...db].join(' ') || 'none given'}`;
  // 4. A different frequency.
  const fa = frequency(a.text);
  const fb = frequency(b.text);
  if (near && disjoint(fa, fb) && (fa.size || fb.size)) return `a different frequency for the same habit: ${[...fa].join(' ') || 'none given'} against ${[...fb].join(' ') || 'none given'}`;
  // 5. Something said to be gone, and said to be there.
  if (near && lost(a.text) !== lost(b.text) && (hasSomething(a.text) || hasSomething(b.text))) return 'one says he has it, the other says it is gone';
  // 6. An allergy against eating it.
  if (near && allergyWord(a.text) !== allergyWord(b.text) && eatsWord(a.text) !== eatsWord(b.text)) return 'one says he cannot have it, the other says he has it';
  // 7. Open against closed.
  const oa = openState(a.text);
  const ob = openState(b.text);
  if (near && oa && ob && oa !== ob) return 'one says open, the other says closed';
  // 8. A different place.
  const pa = differing(contentWords(a.text, PLACE_VERB), contentWords(b.text, PLACE_VERB));
  if (near && placeVerbs(a.text) && placeVerbs(b.text) && pa) return `a different place for the same thing: ${pa.onlyA.join(' ')} against ${pa.onlyB.join(' ')}`;
  // 9. A different name or person.
  const nm = differing(contentWords(a.text, NAME_VERB), contentWords(b.text, NAME_VERB));
  if (near && nameVerbs(a.text) && nameVerbs(b.text) && nm) return `a different name for the same thing: ${nm.onlyA.join(' ')} against ${nm.onlyB.join(' ')}`;
  // 10. The same verb with a different value: "prefers tea" against "prefers coffee". A different verb is a
  //  different statement, not a contradiction, so it needs one verb in common.
  const va = valueAfterVerb(a.text);
  const vb = valueAfterVerb(b.text);
  const commonVerb = [...va.verbs].some((v) => vb.verbs.has(v));
  if (commonVerb && va.values.size && vb.values.size && disjoint(va.values, vb.values)) {
    return `a different value in the same statement: ${[...va.values].join(' ')} against ${[...vb.values].join(' ')}`;
  }
  // 11. Two different answers about the same thing: "the flat is on the third floor" against "the flat is on the
  //  fifth floor" - the same sentence with one answer swapped. Same size, at most two words apart, each side
  //  saying something the other does not, so an added detail or a different attribute is not caught here.
  const copula = (t: string[]) => t.includes('is') || t.includes('are') || t.includes('was');
  const ca = contentWords(a.text, new Set(['is', 'are', 'was', 'be']));
  const cb = contentWords(b.text, new Set(['is', 'are', 'was', 'be']));
  if (near && copula(words(a.text)) && copula(words(b.text)) && ca.size === cb.size && ca.size > 1) {
    const onlyA = [...ca].filter((x) => !cb.has(x));
    const onlyB = [...cb].filter((x) => !ca.has(x));
    if (onlyA.length && onlyB.length && onlyA.length + onlyB.length <= 2) return `two different answers about the same thing: ${onlyA.join(' ')} against ${onlyB.join(' ')}`;
  }
  return null;
}

/** The pairs code cannot settle: same category, the same subject, and no decidable kind between them. These go to
 *  the model on the free chain, which reads both texts and judges; nothing is paid and nothing is flagged until it
 *  says so. */
export function ambiguousCandidates(rows: Doc[], candidate: Doc): Candidate[] {
  const out: Candidate[] = [];
  for (const row of rows) {
    if (String(row._id ?? row.id ?? '') && String(row._id ?? row.id ?? '') === String(candidate._id ?? candidate.id ?? '')) continue;
    if (String(row.category ?? '') !== String(candidate.category ?? '')) continue;
    if (conflictBetween(row, candidate)) continue;
    if (pastMarked(row.text) !== pastMarked(candidate.text)) continue;
    const suba = subjectOf(row.text);
    const subb = subjectOf(candidate.text);
    if (!sameSubject(suba, subb)) continue;
    out.push({ withId: String(row._id ?? row.id ?? ''), text: String(row.text ?? ''), subject: suba.join(' ') });
  }
  return out;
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

/** The instruction the chat model gets for the pairs code could not settle: it judges, it never guesses, and it
 *  reports a contradiction in the same one-line shape the code uses. */
export const ambiguityNote = (cands: Candidate[]): string =>
  cands.length
    ? ` SAME-SUBJECT ENTRIES TO JUDGE (code could not call these either way): ${cands
        .map((c) => `"${c.text}" (about ${c.subject})`)
        .join(' | ')}. Read the new statement against each one. If it contradicts it, say so plainly in the form IN TENSION WITH "<that entry>": <why in a few words>; if it does not, say nothing about it. Do not invent a tension, and never claim the old entry was changed.`
    : '';
