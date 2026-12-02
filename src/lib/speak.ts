/**
 * Stage 16: the voice hears what the HUD only shows as chips. The server strips
 * the SOURCE/QUESTION marker lines into metadata before the reply renders, so a
 * voice-only user would never hear JARVIS's one clarifying question or learn
 * that a claim went unconfirmed. spokenReply() folds that metadata back into
 * the spoken text, in the reply's own language.
 */

export interface SpokenHonesty {
  question?: string | null;
  flags?: string[];
}

const ARABIC = /[\u0600-\u06FF]/;

export function spokenReply(text: string, honesty?: SpokenHonesty | null): string {
  let out = String(text ?? '').trim();
  const arabic = ARABIC.test(out);
  if (honesty?.flags?.length) {
    out += arabic
      ? ' تنبيه: في حاجة قلتها مش متأكدة من أي أداة، شوف السطر العنبري في الشات.'
      : ' Heads up: one thing I just said was not confirmed by any tool - the amber line in chat has it.';
  }
  if (honesty?.question) {
    out += (out ? ' ' : '') + String(honesty.question).trim();
  }
  return out;
}
