/**
 * Stage 14: smart clarification. At a load-bearing gap — a missing recipient,
 * time, amount, address, file or choice where a wrong guess would send the
 * wrong thing or waste the user's trust — JARVIS asks exactly ONE question,
 * the one whose answer unblocks the most, and stops. It never guesses the
 * load-bearing value and never stacks a list of questions. Gaps that are not
 * load-bearing are filled with a stated assumption.
 * The one question is written as a final QUESTION: line so the server can
 * lift it into HUD metadata (a green JARVIS ASKS chip under the reply).
 */

export const CLARIFICATION_RULE =
  'CLARIFICATION. When the user\'s request has a load-bearing gap — a missing recipient, time, date, amount, address, file, or a choice where a wrong guess would send the wrong thing, book the wrong option, or waste the user\'s money or trust — do not guess and do not invent the missing value. Ask exactly ONE question: the single question whose answer unblocks the most, phrased plainly, and stop there. Never stack several questions, never attach a guessed plan after the question. Write that one question as the very last line of the reply in this form: QUESTION: <the question, in the user\'s language>. Everything after that marker is ignored, so keep it one line. For gaps that are NOT load-bearing (style, order, wording, arrangement), choose the most reasonable option, act, and mention what you assumed in one short clause. If you use the QUESTION line and also owe a SOURCE line, the QUESTION line comes last.';

const QUESTION_RE = /(?:^|\n)\s*QUESTION:\s*([^\n]{4,300})\s*$/i;

/** Lifts the trailing QUESTION line out of a reply. */
export function parseQuestionLine(text: string): { text: string; question: string | null } {
  const t = String(text ?? '');
  const m = t.match(QUESTION_RE);
  if (!m) return { text: t.trim(), question: null };
  return { text: t.slice(0, m.index).trim(), question: m[1].trim() };
}
