import type { MdBlock, MdInline } from '../lib/markdown';
import { parseMarkdown } from '../lib/markdown';

function Inline({ nodes }: { nodes: MdInline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        if (n.t === 'text') return <span key={i}>{n.v}</span>;
        if (n.t === 'code') return <code key={i} className="bg-black/60 border border-[rgba(var(--primary-rgb),0.25)] rounded px-1 py-px text-[var(--accent)]">{n.v}</code>;
        if (n.t === 'bold') return <b key={i} className="text-white font-bold"><Inline nodes={n.v} /></b>;
        if (n.t === 'italic') return <i key={i}><Inline nodes={n.v} /></i>;
        if (n.t === 'link') return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className="text-[var(--primary)] underline underline-offset-2 break-all hover:text-white"><Inline nodes={n.v} /></a>;
        return (
          <a key={i} href={n.src} target="_blank" rel="noopener noreferrer" title={n.alt || 'image'}>
            <img src={n.src} alt={n.alt || 'image'} className="my-1 max-h-48 max-w-full rounded-lg border border-[rgba(var(--primary-rgb),0.35)]" loading="lazy" />
          </a>
        );
      })}
    </>
  );
}

function Block({ b }: { b: MdBlock }) {
  if (b.t === 'h') {
    const cls = b.level <= 2 ? 'text-[13px] text-[var(--primary)]' : 'text-[12px] text-[var(--text-main)]';
    return <div dir="auto" className={`font-orbitron font-bold tracking-wider mt-1 ${cls}`}><Inline nodes={b.v} /></div>;
  }
  if (b.t === 'codeblock') return <pre dir="ltr" className="bg-black/70 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2 my-1 overflow-x-auto whitespace-pre text-[var(--accent)] text-[10px] leading-relaxed">{b.v}</pre>;
  if (b.t === 'ul') return <ul dir="auto" className="list-disc pl-4 my-0.5 space-y-0.5 marker:text-[var(--primary)]">{b.items.map((it, i) => <li key={i} dir="auto"><Inline nodes={it} /></li>)}</ul>;
  if (b.t === 'ol') return <ol dir="auto" className="list-decimal pl-4 my-0.5 space-y-0.5 marker:text-[var(--primary)]">{b.items.map((it, i) => <li key={i} dir="auto"><Inline nodes={it} /></li>)}</ol>;
  return (
    <div className="space-y-0.5">
      {b.lines.map((ln, i) => <div key={i} dir="auto" className="bidi-line"><Inline nodes={ln} /></div>)}
    </div>
  );
}

/** Renders a chat message as formatted markdown: bold, lists, code, clickable links, inline images. */
export function Markdown({ text }: { text: string }) {
  return (
    <div dir="auto" className="space-y-1 break-words">
      {parseMarkdown(text).map((b, i) => <Block key={i} b={b} />)}
    </div>
  );
}
