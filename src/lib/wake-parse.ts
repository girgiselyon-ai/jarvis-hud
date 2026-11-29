/** Pure: does a transcript start with the wake word, and what follows it? */
export function parseWake(transcript: string): { hit: boolean; rest: string } {
  const t = transcript.trim().replace(/^[\s,.!?،]+/, '');
  const m = t.match(/^(?:(?:hey|ok|okay|hi|يا|هاي)[\s,]+)?(?:j\.?a\.?r\.?v\.?i\.?s|jarvis|جارفس|جارفيس|جارفز)(?=[\s,.:!?،]|$)[\s,.:!?،]*/i);
  if (!m) return { hit: false, rest: '' };
  return { hit: true, rest: t.slice(m[0].length).trim() };
}
