/**
 * The route's fallback note, collapsed for the banner.
 *
 * The ladder can try the same provider several times in one turn, so the raw note repeats a line per attempt
 * ("Gemini: skipped...; Gemini: skipped...") and a six-provider turn covered a third of the screen with one
 * paragraph. This keeps one line per provider with the count of attempts, so the banner stays readable and the
 * information (which provider was skipped, and why) survives.
 *
 * The raw note is "Label: reason" segments joined by "; ". A segment without a colon is kept as its own line.
 */
export interface FallbackLine {
  label: string;
  reason: string;
  count: number;
}

export function fallbackLines(raw: string): FallbackLine[] {
  const seen = new Map<string, FallbackLine>();
  for (const segment of String(raw ?? '').split(';')) {
    const text = segment.trim();
    if (!text) continue;
    const at = text.indexOf(':');
    const label = at > 0 ? text.slice(0, at).trim() : 'route';
    const reason = at > 0 ? text.slice(at + 1).trim() : text;
    const key = label.toLowerCase();
    const hit = seen.get(key);
    if (!hit) { seen.set(key, { label, reason, count: 1 }); continue; }
    hit.count += 1;
    // Keep the first reason a provider gave: that is the one that decided the skip, later ones are repeats.
    if (reason && !hit.reason) hit.reason = reason;
  }
  return [...seen.values()];
}

/** At most `max` lines: the biggest offenders first, then one line saying how many providers were left out. */
export function summarizeFallback(raw: string, max = 3): string[] {
  const lines = fallbackLines(raw);
  if (!lines.length) return [];
  const ranked = [...lines].sort((a, b) => b.count - a.count);
  const one = (l: FallbackLine): string => `${l.label}${l.count > 1 ? ` x${l.count}` : ''}: ${l.reason}`;
  if (ranked.length <= max) return ranked.map(one);
  const kept = ranked.slice(0, Math.max(1, max - 1)).map(one);
  kept.push(`and ${ranked.length - kept.length} more`);
  return kept;
}
