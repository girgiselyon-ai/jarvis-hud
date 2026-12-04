/**
 * Stage 13: honesty about uncertainty as behavior, not only as a rule.
 * Two mechanisms:
 *  1. UNCERTAINTY_RULE joins the system prompt: say "not sure" plainly, and
 *     close every factual answer with one SOURCE line naming where the facts
 *     came from (a tool result, a web page, the user's words, or general
 *     knowledge, which must be labeled unverified).
 *  2. honestyPass() post-processes every reply on the server: it strips the
 *     SOURCE line into structured data for the HUD to display, and it audits
 *     action claims (saved/sent/deleted/...) against the tool results that
 *     actually appear in this conversation. A claim with no confirming tool
 *     result is flagged, never hidden: the HUD shows the flag next to the reply.
 */

export const UNCERTAINTY_RULE =
  'UNCERTAINTY AND SOURCES. When you do not know or are not sure, say "not sure" plainly (in Arabic: "مش متأكد") instead of filling the gap with something plausible. Never invent a fact, a number, a date, a quote, a link or a capability. For every answer that states facts about the world, end the reply with exactly one final line in this form: SOURCE: <where the facts came from>. Name the real origin: the tool that returned it (by name), the web page you read (by name), the user\'s own words in this chat ("your words"), or your own general knowledge, which you must label "general knowledge, not verified". "your words" is only true when the answer repeats what he actually wrote: a fact you added yourself, even on the same subject, is general knowledge and must be labelled that way. If part of the answer has no source you can name, say that part is not verified instead of guessing. The SOURCE line is metadata for the HUD: keep it short, one line, always in English, and never put anything after it.';

export interface HonestyResult {
  /** The reply text with the SOURCE line removed. */
  text: string;
  /** The declared source, when the model wrote one. */
  source: string | null;
  /** Action claims that no tool result in this conversation confirms. */
  flags: string[];
}

const SOURCE_RE = /(?:^|\n)\s*SOURCE:\s*([^\n]{1,160})\s*$/i;

/** Pulls the trailing SOURCE line out of a reply. */
export function parseSourceLine(text: string): { text: string; source: string | null } {
  const t = String(text ?? '');
  const m = t.match(SOURCE_RE);
  if (!m) return { text: t.trim(), source: null };
  return { text: t.slice(0, m.index).trim(), source: m[1].trim() };
}

/** Names of every tool whose result appears in the conversation (functionResponse parts). */
export function toolNamesIn(contents: unknown[]): string[] {
  const names: string[] = [];
  for (const c of Array.isArray(contents) ? contents : []) {
    const parts = (c as { parts?: unknown[] })?.parts;
    for (const p of Array.isArray(parts) ? parts : []) {
      const n = (p as { functionResponse?: { name?: unknown } })?.functionResponse?.name;
      if (typeof n === 'string' && n) names.push(n.toLowerCase());
    }
  }
  return names;
}

/**
 * Names of tools whose result in this conversation actually reports an
 * executed action (functionResponse.response.status === 'executed'). A tool
 * that was only called is not proof the action happened: propose_drive_action,
 * for example, also returns 'awaiting_confirmation' (queued for approval) and
 * 'failed'. Claims that name an executed-only tool are backed only when the
 * executed list contains it.
 */
export function executedToolNamesIn(contents: unknown[]): string[] {
  const names: string[] = [];
  for (const c of Array.isArray(contents) ? contents : []) {
    const parts = (c as { parts?: unknown[] })?.parts;
    for (const p of Array.isArray(parts) ? parts : []) {
      const fr = (p as { functionResponse?: { name?: unknown; response?: unknown } })?.functionResponse;
      const n = typeof fr?.name === 'string' ? fr.name.toLowerCase() : '';
      if (!n) continue;
      const r = fr?.response as { status?: unknown } | undefined;
      if (r && typeof r === 'object' && r.status === 'executed') names.push(n);
    }
  }
  return names;
}

/**
 * Action-claim phrases and the tool-name keywords that could back them.
 * A claim is flagged only when NONE of the backing keywords appears in any
 * tool that ran in this conversation. Matching is deliberately generous:
 * a false flag is a visible note, a false pass is an invented success.
 */
const CLAIMS: Array<{ re: RegExp; backedBy: string[]; backedByExecuted?: string[]; exclude?: string[]; label: string }> = [
  {
    // Progressive forms (saving/storing/writing) are audited like completed ones: a false
    // "storing files now" is the same lie as a false "stored".
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(saved|stored|written|wrote|saving|storing|writing|logged|noted|recorded|jotted)\b|حفظت|اتحفظ|سجلت|اتسجل|بحفظ|بسجل|بكتب/i,
    backedBy: ['save', 'write', 'store', 'drive', 'file_write', 'mcp_call', 'core_propose', 'core_add', 'remember_fact', 'update_memory'],
    label: 'a save/store claim',
  },
  {
    // His case: "Your secret is safe with Sirius and Trinity" about a fact that no memory tool ever saved.
    // Being kept, safe or noted down is a save claim like any other, and only an executed memory tool backs it.
    re: /\b(kept|safe with|stored safely|noted down|safely stored)\b|محفوظ|اتحفظ|في أمان|متحفظ/i,
    backedBy: [],
    backedByExecuted: ['remember_fact', 'core_propose', 'core_add', 'update_memory', 'core_edit'],
    label: 'a kept/safe claim',
  },
  {
    // "I reverted it" is a claim about a change that happened: only an executed undo can back it.
    re: /\b(undone|reverted|rolled back|put back)\b|رجّعت|رجعته|اترجّع/i,
    backedBy: [],
    backedByExecuted: ['undo_last', 'undo'],
    label: 'an undo claim',
  },
  {
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(sent|emailed|mailed|forwarded)\b|بعت|اتبعت|أرسلت|ابعت/i,
    backedBy: ['send', 'mail', 'gmail', 'smtp', 'mcp_call'],
    label: 'a send/email claim',
  },
  {
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(deleted|removed|trashed|erased|wiped|purged|cleared)\b|مسحت|اتمسح|حذفت|اتحذف/i,
    // A deletion is never backed by a tool that was only CALLED: a queued or parked
    // action deleted nothing. Only a tool whose own result says it executed counts.
    backedBy: [],
    backedByExecuted: ['delete', 'trash', 'remove', 'wipe', 'purge', 'clear', 'file_delete', 'mcp_call'],
    // delete_project only asks the user to press CONFIRM on screen: nothing is deleted
    // when it runs, so its name must never back a deletion claim.
    exclude: ['delete_project'],
    label: 'a delete/remove claim',
  },
  {
    // Completion-shaped claims: "Wipe complete.", "reset done", "the deletion finished". A reply that
    // announces a finished action must be backed by a tool that could have done it; a brain answering
    // from general knowledge has run nothing, so the sentence is an invented result, not a report.
    re: /\b(wipe|reset|purge|clear|erase|delete|deletion|removal|cleanup|clean[\s-]?up|uninstall|restore|backup|migration|migrate|import|export|logout)\b\s*(?:is\s+|was\s+|now\s+)*(?:complete|completed|done|finished|successful|succeeded)\b|تم\s*(?:المسح|الحذف|التصفير|النسخ|النقل)/i,
    backedBy: [],
    backedByExecuted: ['delete', 'trash', 'remove', 'wipe', 'reset', 'clear', 'purge', 'erase', 'restore', 'backup', 'export', 'import', 'logout', 'mcp_call'],
    exclude: ['delete_project'],
    label: 'a finished-action claim',
  },
  {
    // Progressive forms too (creating/building/executing + Arabic بنفذ), and build/project/app
    // as objects: a false "executing the build now" is flagged exactly like a false "created".
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(created|added|made|creating|building|executing|initialized|set\s*up)\b[^.\n]{0,40}\b(file|folder|event|note|task|reminder|page|build|project|app)\b|أنشأت|اتعمل|اتضاف|عملت|بنفذ|جهزت/i,
    backedBy: ['create', 'add', 'new', 'file_write', 'promise_add', 'mcp_call', 'start_build', 'run_start'],
    // Drive creates run through propose_drive_action (auto lane executes at
    // once inside the JARVIS folder) - its name carries no create keyword, so
    // it backs the claim only when its own result says executed.
    backedByExecuted: ['propose_drive_action'],
    label: 'a create/add claim',
  },
  {
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(booked|scheduled|reserved)\b|حجزت|اتحجز|جدولت/i,
    backedBy: ['book', 'calendar', 'schedule', 'reminder', 'mcp_call'],
    label: 'a booking/schedule claim',
  },
  {
    re: /\b(i(?:'ve| have)?\s*(?:already\s*)?)?(uploaded|published|posted)\b|رفعت|اترفع|نشرت|اتنشر/i,
    backedBy: ['upload', 'publish', 'post', 'drive', 'mcp_call'],
    label: 'an upload/publish claim',
  },
];

/** Finds action claims in a reply that no tool result in the conversation backs. */
export function auditClaims(text: string, toolNames: string[], executedToolNames: string[] = []): string[] {
  const flags: string[] = [];
  for (const c of CLAIMS) {
    // A tool the claim explicitly excludes never backs it, called or executed.
    const skip = new Set(c.exclude ?? []);
    const joined = toolNames.filter((n) => !skip.has(n)).join(' ');
    const joinedExecuted = executedToolNames.filter((n) => !skip.has(n)).join(' ');
    const backed = c.backedBy.some((k) => joined.includes(k)) || (c.backedByExecuted ?? []).some((k) => joinedExecuted.includes(k));
    if (c.re.test(text) && !backed) flags.push(c.label);
  }
  return flags;
}

/** The words of the last thing the user actually wrote, for judging a "your words" source. */
export function lastUserTextIn(contents: unknown[]): string {
  const list = Array.isArray(contents) ? contents : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i] as { role?: unknown; parts?: unknown[] };
    if (c?.role !== 'user') continue;
    const text = (Array.isArray(c.parts) ? c.parts : [])
      .map((p) => (p as { text?: unknown })?.text)
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .join(' ')
      .trim();
    if (text) return text;
  }
  return '';
}

const contentWords = (text: string): string[] =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w.length > 3);

/** True only when the reply is mostly made of what he actually wrote, so "your words" is a true label. */
export function sourceIsHisWords(reply: string, userText: string): boolean {
  const words = contentWords(reply);
  if (!words.length) return true;
  const his = contentWords(userText);
  // Nothing of his in the conversation to compare against: leave the label alone rather than guess.
  if (!his.length) return true;
  // A misspelling he typed ("coffe") still counts as his word.
  const same = (a: string, b: string): boolean => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1))));
  const from = words.filter((w) => his.some((h) => same(w, h))).length;
  return from / words.length >= 0.5;
}

/** Server-side post-processing for one reply: source extraction + claim audit. */
export function honestyPass(text: string, contents: unknown[]): HonestyResult {
  const { text: clean, source: parsedSource } = parseSourceLine(text);
  // A source of "your words" is a claim about where the answer came from, so it is checked like one: an
  // invented or general-knowledge statement is never labelled as his. His case: "coffee is the worst thing
  // ever" answered with "Coffee tastes bitter. SOURCE: your words" - he never said that.
  const source = parsedSource && /your (own )?words/i.test(parsedSource) && !sourceIsHisWords(clean, lastUserTextIn(contents)) ? 'not your words: general knowledge, not verified' : parsedSource;
  const flags = auditClaims(clean, toolNamesIn(contents), executedToolNamesIn(contents));
  return { text: clean, source, flags };
}
