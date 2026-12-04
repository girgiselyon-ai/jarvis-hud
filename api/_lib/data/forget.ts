/**
 * Matching saved facts against a plain request to forget something - "everything saying I hate coffee".
 * Deterministic and explainable: no model call, so the same request always lists the same entries, and
 * the card can show exactly what would go before anything is touched.
 *
 * It is tolerant on purpose. A misspelling like "coffe" still finds "coffee", the Arabic article does not
 * hide a word, and the FEELING in the request decides which entries are listed: asking to forget what he
 * hates never lists the entry that says he loves it. The request names a thing and a feeling; an entry is
 * a match only when it is about that thing with that same feeling.
 */
import { sentiment, subjectOf } from './memory-conflicts.js';

/** Words that say what to do, or how to name the records, and are never part of the thing being forgotten. */
const QUERY_STOP = new Set([
  'everything', 'anything', 'all', 'every', 'each', 'record', 'records', 'entry', 'entries', 'fact', 'facts',
  'note', 'notes', 'memory', 'memories', 'saying', 'say', 'says', 'said', 'tell', 'tells', 'telling', 'mention', 'mentions', 'mentioning',
  'about', 'related', 'regarding', 'saved', 'stored', 'kept', 'delete', 'remove', 'forget', 'clear', 'erase',
  'wipe', 'purge', 'drop', 'that', 'which', 'what', 'whatever', 'who', 'whom', 'whose', 'where', 'when', 'thing', 'things', 'stuff', 'please', 'my', 'your',
  'كل', 'حاجة', 'حاجات', 'سجل', 'سجلات', 'معلومات', 'معلومة', 'ذاكرة', 'اللي', 'بيقول', 'بتقول', 'قال',
  'إني', 'اني', 'إن', 'أن', 'عن', 'احذف', 'امسح', 'حذف', 'مسح', 'اشيل', 'شيل', 'الخاصة', 'بتاع', 'بتاعة',
]);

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

/** The Arabic definite article is not part of the word it is attached to: "القهوة" and "قهوة" are one thing. */
const bare = (w: string): string => (w.length > 3 ? w.replace(/^ال/, '') : w);
const sameWord = (a: string, b: string): boolean => {
  const x = bare(a);
  const y = bare(b);
  return x === y || (editsAllowed(y) > 0 && withinEdits(x, y, editsAllowed(y)));
};

export interface ForgetQuery {
  /** The thing the request is about, with the feeling and the filler words taken out. */
  subject: string[];
  /** 1 for "the ones that say I like it", -1 for "the ones that say I hate it", 0 when the request names no feeling. */
  feeling: 1 | -1 | 0;
}

/** What a request to forget is actually asking for. Empty subject means the request named no thing at all. */
export function parseForgetQuery(text: unknown): ForgetQuery {
  const subject = subjectOf(text).filter((w) => !QUERY_STOP.has(w) && !QUERY_STOP.has(bare(w)));
  return { subject, feeling: sentiment(text) };
}

export interface ForgetMatch<T> {
  row: T;
  /** Why this entry is on the list, in the words the card shows him. */
  why: string;
}

/** Every entry the request names: about the same thing, and with the same feeling when the request names one. */
export function forgetMatches<T extends { text: string }>(rows: T[], query: unknown): Array<ForgetMatch<T>> {
  const { subject: asked, feeling } = parseForgetQuery(query);
  if (!asked.length) return [];
  const out: Array<ForgetMatch<T>> = [];
  for (const row of rows) {
    const own = subjectOf(row.text);
    // Every word he named must be in the entry, misspellings and the Arabic article allowed.
    if (!asked.every((q) => own.some((r) => sameWord(q, r)))) continue;
    const felt = sentiment(row.text);
    // "saying I hate coffee" lists the entries against coffee, never the one that says he loves it.
    if (feeling !== 0 && felt !== feeling) continue;
    out.push({ row, why: `about ${asked.join(' ')}${feeling === -1 ? ', and against it' : feeling === 1 ? ', and for it' : ''}` });
  }
  return out;
}
