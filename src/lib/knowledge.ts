/** Split a long text into parts of at most `size` characters, cutting at paragraph or sentence edges when possible. */
export function splitParts(text: string, size = 24000): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const win = text.slice(i + Math.floor(size * 0.7), end);
      const k = Math.max(win.lastIndexOf('\n\n'), win.lastIndexOf('\n'), win.lastIndexOf('. '));
      if (k > 0) end = i + Math.floor(size * 0.7) + k + 1;
    }
    out.push(text.slice(i, end));
    i = end;
  }
  return out.filter((p) => p.length > 0);
}
