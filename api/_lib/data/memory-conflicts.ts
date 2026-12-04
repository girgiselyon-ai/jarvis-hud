/**
 * Conflict detection between memory entries. Deterministic and explainable: no model call, so the same two
 * entries always give the same answer, and every flag carries the reason in plain words.
 *
 * It flags only what it can show: a flipped negation, a different number, or a different value in an otherwise
 * identical statement. It never blocks a save; it reports, so the owner decides.
 */
import { trustOf, type MemoryTrust } from './memory.js';

type Doc = Record<string, any>;

export interface Conflict { withId: string; text: string; why: string; trust: MemoryTrust }

const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'my', 'his', 'her', 'it', 'its', 'that', 'this', 'with', 'as', 'by', 'from', 'about', 'i', 'he', 'she', 'they', 'we', 'you']);
const NEG = new Set(['not', 'no', 'never', 'none', 'cannot', 'cant', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'without', 'dislikes', 'hates', 'stopped', 'avoid', 'avoids']);
const VERB = new Set(['prefers', 'prefer', 'likes', 'like', 'wants', 'want', 'uses', 'use', 'lives', 'live', 'works', 'work', 'takes', 'take', 'drinks', 'drink', 'eats', 'eat', 'keeps', 'keep', 'sleeps', 'sleep', 'reads', 'read', 'drives', 'drive', 'studies', 'study', 'speaks', 'speak', 'plays', 'play']);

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
  if (String(a.category ?? '') !== String(b.category ?? '')) return null;
  if (String(a._id ?? a.id ?? '') && String(a._id ?? a.id ?? '') === String(b._id ?? b.id ?? '')) return null;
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
