/**
 * Tiny safe markdown for JARVIS chat: a parser to a typed node tree plus a
 * speakable-text stripper. No HTML is ever injected; the React renderer in
 * components/Markdown.tsx walks the tree. Supports headings, bold, italic,
 * inline code, fenced code blocks, bullet and numbered lists, [links](url),
 * bare URLs, and ![images](url) (https/data-image only).
 */

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'bold'; v: MdInline[] }
  | { t: 'italic'; v: MdInline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; v: MdInline[] }
  | { t: 'image'; src: string; alt: string };

export type MdBlock =
  | { t: 'p'; lines: MdInline[][] }
  | { t: 'h'; level: number; v: MdInline[] }
  | { t: 'ul'; items: MdInline[][] }
  | { t: 'ol'; items: MdInline[][] }
  | { t: 'codeblock'; v: string };

const SAFE_HREF = /^(https?:\/\/|mailto:)/i;
const SAFE_IMG = /^(https:\/\/|data:image\/)/i;

// Local per call: the recursion below would clobber a shared regex's lastIndex.
const inlineRe = () => /(`[^`\n]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(_[^_\n]+_)|(!\[[^\]]*\]\([^)\s]+\))|(\[[^\]]+\]\([^)\s]+\))|(https?:\/\/[^\s)\]]+)/g;

export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  let last = 0;
  const RE = inlineRe();
  for (let m = RE.exec(text); m; m = RE.exec(text)) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    const [whole, code, bold, star, under, img, link, url] = m;
    if (code) out.push({ t: 'code', v: code.slice(1, -1) });
    else if (bold) out.push({ t: 'bold', v: parseInline(bold.slice(2, -2)) });
    else if (star) out.push({ t: 'italic', v: parseInline(star.slice(1, -1)) });
    else if (under) out.push({ t: 'italic', v: parseInline(under.slice(1, -1)) });
    else if (img) {
      const mm = img.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      if (mm && SAFE_IMG.test(mm[2])) out.push({ t: 'image', alt: mm[1], src: mm[2] });
      else out.push({ t: 'text', v: whole });
    } else if (link) {
      const mm = link.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (mm && SAFE_HREF.test(mm[2])) out.push({ t: 'link', href: mm[2], v: parseInline(mm[1]) });
      else out.push({ t: 'text', v: whole });
    } else if (url) out.push({ t: 'link', href: url, v: [{ t: 'text', v: url }] });
    last = m.index + whole.length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

export function parseMarkdown(src: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++; // closing fence (or end)
      blocks.push({ t: 'codeblock', v: buf.join('\n') });
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { blocks.push({ t: 'h', level: h[1].length, v: parseInline(h[2]) }); i++; continue; }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: MdInline[][] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { items.push(parseInline(lines[i].replace(/^\s*[-*•]\s+/, ''))); i++; }
      blocks.push({ t: 'ul', items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: MdInline[][] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(parseInline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))); i++; }
      blocks.push({ t: 'ol', items });
      continue;
    }
    // paragraph: consecutive non-empty, non-structural lines; each line renders as its own row
    const plines: MdInline[][] = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^```/.test(lines[i]) && !/^(#{1,4})\s/.test(lines[i]) && !/^\s*[-*•]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) {
      plines.push(parseInline(lines[i]));
      i++;
    }
    if (plines.length) blocks.push({ t: 'p', lines: plines });
    else i++; // blank line
  }
  return blocks;
}

/** Flattens inline nodes back to readable plain text (for speech). */
function inlinePlain(v: MdInline[]): string {
  return v.map((n) => {
    if (n.t === 'text' || n.t === 'code') return n.v;
    if (n.t === 'link') return inlinePlain(n.v);
    if (n.t === 'image') return n.alt ? `image ${n.alt}` : 'image';
    return inlinePlain(n.v);
  }).join('');
}

/** What the voice should say: no asterisks, no raw URLs, no code fences. */
export function speakable(src: string): string {
  return parseMarkdown(src).map((b) => {
    if (b.t === 'codeblock') return 'code block.';
    if (b.t === 'h') return inlinePlain(b.v);
    if (b.t === 'ul' || b.t === 'ol') return b.items.map(inlinePlain).join('. ');
    return b.lines.map(inlinePlain).join('. ');
  }).join('. ').replace(/https?:\/\/[^\s]+/g, 'link').replace(/\s+/g, ' ').trim();
}
