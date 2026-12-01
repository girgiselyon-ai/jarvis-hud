import { Fragment, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { continueAfterDecision } from '../lib/jarvis';

interface Page { slug: string; title: string; body: string; status: string; by: string; links: string[]; broken: string[]; backlinks: string[]; sources: Array<{ kind: string; label: string }>; updatedAt: string; driveVersions: number }
interface Prop { id: string; slug: string; title: string; body: string; current: string | null; at: string }
async function post(body: Record<string, unknown>) {
  const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, any> };
}
const box = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-2 py-1 font-mono-tech text-xs text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';
const slugOf = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);

export function WikiPanel() {
  const [pages, setPages] = useState<Page[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [ed, setEd] = useState<{ slug?: string; title: string; body: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const refresh = async () => { const { j } = await post({ action: 'wiki_list' }); setPages(j.pages ?? []); setProps(j.proposals ?? []); };
  useEffect(() => { void refresh(); }, []);
  const page = pages.find((p) => p.slug === cur) ?? null;
  const drafts = pages.filter((p) => p.status === 'draft');
  const qq = q.trim().toLowerCase();
  const shown = (qq ? pages.filter((p) => `${p.title} ${p.body}`.toLowerCase().includes(qq)) : pages).slice().sort((a, b) => Number(b.status === 'draft') - Number(a.status === 'draft') || a.title.localeCompare(b.title));
  const go = (title: string) => { const s = slugOf(title); if (pages.some((p) => p.slug === s)) setCur(s); else setEd({ title, body: '' }); };
  const save = async () => { if (!ed) return; const { ok, j } = await post({ action: 'wiki_save', slug: ed.slug, title: ed.title, body: ed.body }); setMsg(ok ? `Saved. ${String(j.mirror ?? '')}` : String(j.error ?? 'refused')); if (ok) { setCur(String(j.slug)); setEd(null); } await refresh(); };
  const decide = async (p: Prop, approve: boolean) => {
    const { ok, j } = await post({ action: 'wiki_decide', id: p.id, approve });
    setMsg(ok ? (approve ? `Approved. ${String(j.mirror ?? '')}` : 'Rejected.') : String(j.error ?? 'failed'));
    if (ok) continueAfterDecision(`the wiki edit for "${p.title}"`, approve);
    await refresh();
  };
  const approveDraft = async (s: string, title?: string) => {
    const { ok, j } = await post({ action: 'wiki_approve_draft', slug: s });
    setMsg(ok ? `Approved. ${String(j.mirror ?? '')}` : String(j.error ?? 'failed'));
    if (ok) continueAfterDecision(`the wiki page "${title ?? s}" (it now exists in your wiki)`);
    await refresh();
  };
  const del = async (p: Page) => { if (!window.confirm(`Delete the page "${p.title}"?\n\nCopies already in Drive JARVIS/wiki stay there.`)) return; await post({ action: 'wiki_delete', slug: p.slug, confirm: true }); setCur(null); await refresh(); };
  const render = (body: string) => body.split(/(\[\[[^\]\n]{1,80}\]\])/g).map((t, i) => {
    const m = /^\[\[([^\]]+)\]\]$/.exec(t);
    if (!m) return <Fragment key={i}>{t}</Fragment>;
    const ok = pages.some((p) => p.slug === slugOf(m[1]));
    return <button key={i} className={ok ? 'text-[var(--primary)] underline' : 'text-[var(--alert)] underline'} title={ok ? 'open' : 'page does not exist yet, click to write it'} onClick={() => go(m[1])}>{m[1]}</button>;
  });
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2.5">
      <div className="panel-header pb-2 flex items-center justify-between flex-wrap gap-2">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">JARVIS WIKI . HIS OWN LINKED PAGES</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{pages.length}/150 pages . stored in the database and mirrored to Drive JARVIS/wiki</span>
      </div>
      <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">Links look like [[Page title]]. Red links are pages that do not exist yet: click one to write it.</span>
      {props.map((p) => (
        <div key={p.id} className="border border-[var(--primary)] rounded-lg p-2 font-mono-tech text-xs flex flex-col gap-1">
          <span className="text-[var(--primary)]">JARVIS PROPOSES AN EDIT TO: {p.title}</span>
          <div className="grid sm:grid-cols-2 gap-2">
            <div><div className="text-[var(--text-dim)]">CURRENT</div><pre className="whitespace-pre-wrap text-[var(--text-main)]">{p.current ?? ''}</pre></div>
            <div><div className="text-[var(--text-dim)]">PROPOSED</div><pre className="whitespace-pre-wrap text-[var(--text-main)]">{p.body}</pre></div>
          </div>
          <div className="flex gap-2"><button className={btn} onClick={() => void decide(p, true)}>APPROVE</button><button className={btn} onClick={() => void decide(p, false)}>REJECT</button></div>
        </div>
      ))}
      {(drafts.length > 0 || props.length > 0) && <div className="font-mono-tech text-[11px] text-[var(--alert)] border border-[var(--alert)]/40 rounded-lg px-2 py-1">WAITING FOR YOU: {drafts.length} draft page(s) (top of the list, marked DRAFT) . {props.length} edit proposal(s) above</div>}
      <div className="flex gap-3 flex-wrap">
        <div className="flex flex-col gap-1 w-full sm:w-[230px] max-h-[60vh] overflow-y-auto">
          <button className={btn} onClick={() => setEd({ title: '', body: '' })}>+ NEW PAGE</button>
          <input className={box} placeholder="search pages" aria-label="search wiki pages" value={q} onChange={(e) => setQ(e.target.value)} />
          {qq && shown.length === 0 && <span className="font-mono-tech text-xs text-[var(--text-dim)]">No page matches.</span>}
          {pages.length === 0 && <span className="font-mono-tech text-xs text-[var(--text-dim)]">Empty. JARVIS fills it as it learns.</span>}
          {shown.map((p) => <button key={p.slug} className={`text-left font-mono-tech text-xs px-2 py-1 border rounded ${cur === p.slug ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-[rgba(var(--primary-rgb),0.2)] text-[var(--text-main)]'}`} onClick={() => { setCur(p.slug); setEd(null); }}>{p.title}{p.status === 'draft' ? ' . DRAFT' : ''}</button>)}
        </div>
        <div className="flex-1 min-w-[240px] flex flex-col gap-2 max-h-[60vh] overflow-y-auto">
          {ed ? (
            <div className="flex flex-col gap-1.5">
              <input className={box} placeholder="title" value={ed.title} disabled={!!ed.slug} onChange={(e) => setEd({ ...ed, title: e.target.value })} />
              <textarea className={`${box} h-48`} maxLength={6000} placeholder="Markdown text, link pages with [[Page title]]" value={ed.body} onChange={(e) => setEd({ ...ed, body: e.target.value })} />
              <div className="flex gap-2 items-center"><span className="font-mono-tech text-[11px] text-[var(--alert)]">UNSAVED CHANGES</span><button className={btn} onClick={() => void save()}>SAVE</button><button className={btn} onClick={() => setEd(null)}>DISCARD</button></div>
            </div>
          ) : page ? (
            <div className="flex flex-col gap-1.5">
              <div className="font-orbitron text-sm text-[var(--primary)]">{page.title} <span className="text-[10px] text-[var(--text-dim)]">{page.status === 'draft' ? 'DRAFT by JARVIS, JARVIS cannot read it yet' : `by ${page.by} . ${page.driveVersions} Drive version(s)`}</span></div>
              <div className="font-mono-tech text-xs text-[var(--text-main)] whitespace-pre-wrap">{render(page.body)}</div>
              {page.sources.length > 0 && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">sources: {page.sources.map((s) => `${s.kind}: ${s.label}`).join(' . ')}</div>}
              {page.backlinks.length > 0 && <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">linked from: {page.backlinks.map((b) => <button key={b} className="text-[var(--primary)] underline mr-2" onClick={() => setCur(b)}>{pages.find((x) => x.slug === b)?.title ?? b}</button>)}</div>}
              <div className="flex gap-3 font-mono-tech text-xs">
                {page.status === 'draft' && <button className={btn} onClick={() => void approveDraft(page.slug, page.title)}>APPROVE DRAFT</button>}
                <button className="text-[var(--primary)]" onClick={() => setEd({ slug: page.slug, title: page.title, body: page.body })}>edit</button>
                <button className="text-[var(--alert)]" onClick={() => { if (window.confirm('Delete this page? It cannot be restored.')) void del(page); }}>delete</button>
              </div>
            </div>
          ) : <span className="font-mono-tech text-xs text-[var(--text-dim)]">Choose a page.</span>}
        </div>
      </div>
      {msg && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">{msg}</div>}
    </div>
  );
}
