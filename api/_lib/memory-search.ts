/** Search memory and past conversations by meaning, not only by the exact word.
 *
 *  Deterministic and free: no model call, no embedding, nothing leaves the app. A word matches when it is the same
 *  word after light stemming, a listed synonym (English and Arabic), or close enough in spelling to be the same word
 *  with a typo. That is what "by meaning" honestly covers here; when nothing scores above the floor the answer is
 *  "nothing found", never the nearest weak guess dressed up as a match.
 */
import { collection } from './data/collections.js';

type Doc = Record<string, any>;

export const FLOOR = 0.34;
export const MAX_RESULTS = 8;

const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'my', 'me', 'i', 'you', 'he', 'she', 'it', 'its', 'we', 'they', 'that', 'this', 'with', 'as', 'by', 'from', 'about', 'did', 'do', 'does', 'what', 'when', 'where', 'who', 'how', 'tell', 'said', 'say',
  'في', 'من', 'على', 'عن', 'الى', 'إلى', 'مع', 'كان', 'كانت', 'هو', 'هي', 'انا', 'أنا', 'انت', 'أنت', 'اللي', 'التي', 'الذي', 'و', 'او', 'أو', 'ما', 'اي', 'إيه', 'ايه', 'قولي', 'قلت', 'عايز', 'عاوز',
]);

/** Groups of words that mean the same thing for this search. Small on purpose: only what is certain. */
const SYNONYMS: string[][] = [
  ['coffee', 'قهوة', 'قهوه'],
  ['car', 'سيارة', 'عربية', 'عربيه', 'vehicle'],
  ['job', 'work', 'عمل', 'شغل', 'وظيفة'],
  ['money', 'cash', 'فلوس', 'مال', 'مبلغ'],
  ['doctor', 'طبيب', 'دكتور', 'physician'],
  ['phone', 'mobile', 'تليفون', 'موبايل', 'هاتف'],
  ['home', 'house', 'بيت', 'منزل', 'شقة'],
  ['flight', 'طيران', 'طيران', 'رحلة', 'trip'],
  ['meeting', 'اجتماع', 'ميتنج', 'meet'],
  ['project', 'مشروع', 'بروجيكت'],
  ['goal', 'هدف', 'target'],
  ['client', 'customer', 'عميل', 'جهة'],
  ['dog', 'كلب', 'dogs'],
  ['food', 'اكل', 'أكل', 'طعام', 'meal'],
  ['book', 'كتاب', 'books'],
  ['invoice', 'فاتورة', 'bill'],
];

const SYN = (() => {
  const m = new Map<string, Set<string>>();
  for (const group of SYNONYMS) {
    const set = new Set(group.map((w) => normalize(w)));
    for (const w of set) {
      const cur = m.get(w) ?? new Set<string>();
      for (const other of set) if (other !== w) cur.add(other);
      m.set(w, cur);
    }
  }
  return m;
})();

/** Lowercase, drop diacritics, unify Arabic letters, and drop the Arabic definite article. */
export function normalize(raw: unknown): string {
  let s = String(raw ?? '').toLowerCase();
  s = s.replace(/[\u064B-\u0652\u0670\u0640]/g, '');
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه');
  s = s.replace(/^ال(?=.{2,})/, '');
  return s.trim();
}

/** Light stemming: enough to make plural and simple verb forms meet their base word. */
export function stem(word: string): string {
  let w = normalize(word);
  if (w.length <= 3) return w;
  w = w.replace(/(ing|ers|ies|ied|ed|es|s)$/, '');
  w = w.replace(/(ات|ين|ون|ها|هم|نا|ة)$/, '');
  return w.length >= 2 ? w : normalize(word);
}

export function tokens(text: unknown): string[] {
  const parts = String(text ?? '').toLowerCase().split(/[^0-9a-z\u0600-\u06FF]+/i).filter(Boolean);
  return parts.filter((p) => p.length > 1 && !STOP.has(p) && !STOP.has(normalize(p))).map(stem).filter(Boolean);
}

const grams = (w: string): Set<string> => {
  const out = new Set<string>();
  for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
  return out;
};

const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const x of a) if (b.has(x)) shared += 1;
  return shared / (a.size + b.size - shared);
};

/** Bounded edit distance: enough to let a swapped, missing or extra letter still meet the word. */
const near = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let k = 1; k <= b.length; k++) {
      const v = Math.min(prev[k] + 1, row[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
      row[k] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
};

/** How well one query word is met by one document word: 1 same word, 0.8 listed synonym, spelling close, else 0. */
export function wordScore(q: string, d: string): number {
  if (q === d) return 1;
  if (SYN.get(q)?.has(d)) return 0.8;
  if (q.length >= 4 && d.length >= 4 && (d.startsWith(q) || q.startsWith(d))) return 0.7;
  if (q.length >= 5 && d.length >= 5) {
    const e = near(q, d, 2);
    if (e <= 1) return 0.8;
    if (e === 2 && q.length >= 6) return 0.45;
  }
  const j = jaccard(grams(q), grams(d));
  if (j >= 0.45) return 0.4 + j * 0.4;
  return 0;
}

export function scoreOf(queryTerms: string[], docTerms: string[]): number {
  if (!queryTerms.length || !docTerms.length) return 0;
  let total = 0;
  for (const q of queryTerms) {
    let best = 0;
    for (const d of docTerms) best = Math.max(best, wordScore(q, d));
    total += best;
  }
  return total / queryTerms.length;
}

/** The line around the first matching word, so a result shows where it matched. */
export function snippet(text: unknown, queryTerms: string[], width = 160): string {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  const low = raw.toLowerCase();
  let at = -1;
  for (const q of queryTerms) {
    const i = low.indexOf(q.slice(0, Math.max(3, Math.min(6, q.length))));
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return raw.slice(0, width);
  const from = Math.max(0, at - Math.floor(width / 3));
  return `${from > 0 ? '...' : ''}${raw.slice(from, from + width)}${from + width < raw.length ? '...' : ''}`;
}

const textOf = (row: Doc): string => String(row.text ?? row.content ?? row.body ?? row.note ?? row.fact ?? row.title ?? '');

/** Every place worth searching, with the label a result carries. */
async function sources(db: any): Promise<Array<{ source: string; id: string; text: string }>> {
  const out: Array<{ source: string; id: string; text: string }> = [];
  const push = (source: string, rows: Doc[], textKey?: string) => {
    for (const r of rows ?? []) {
      const text = textKey ? String(r[textKey] ?? '') : textOf(r);
      if (text) out.push({ source, id: String(r._id ?? ''), text: text.slice(0, 8000) });
    }
  };
  const grab = async (name: string): Promise<Doc[]> => {
    try {
      const col = collection(db, name as any).raw;
      return await col.find({}).toArray();
    } catch {
      return [];
    }
  };
  push('memory', await grab('core_memory'));
  push('memory', await grab('memories'));
  push('knowledge', await grab('know_chunks'));
  const convos = await grab('conversations');
  for (const c of convos) {
    const msgs: Doc[] = Array.isArray(c.messages) ? c.messages : [];
    for (const m of msgs) {
      const text = String(m.text ?? m.content ?? '');
      if (text) out.push({ source: 'conversation', id: String(c._id ?? ''), text: text.slice(0, 8000) });
    }
  }
  return out;
}

export async function semanticSearch(db: any, b: Doc): Promise<Doc> {
  const query = String(b?.query ?? '').trim();
  if (!query) return { ok: false, error: 'ask something to search for' };
  const terms = [...new Set(tokens(query))];
  if (!terms.length) return { ok: false, error: 'that query has no searchable words' };
  const limit = Math.max(1, Math.min(MAX_RESULTS, Number(b?.limit) || 5));
  const all = await sources(db);
  const scored = all
    .map((row) => ({ ...row, score: scoreOf(terms, tokens(row.text)) }))
    .filter((r) => r.score >= FLOOR)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, limit)
    .map((r) => ({ source: r.source, id: r.id, score: Number(r.score.toFixed(2)), snippet: snippet(r.text, terms) }));
  return {
    ok: true,
    query,
    terms,
    found: scored.length,
    results: scored,
    note: scored.length
      ? 'Matched by word form, a listed synonym or spelling closeness. The score is shown, so a weak match is visible as weak.'
      : 'Nothing found above the match floor. That is an honest empty result, not the nearest guess: nothing in memory or past conversations is close to these words.',
  };
}
