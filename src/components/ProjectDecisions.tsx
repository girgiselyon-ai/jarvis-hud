import { useState } from 'react';
import { addDecision, approveDecision, rejectDecision, removeDecision, type Project } from '../lib/projects';

const field = 'bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1 font-mono-tech text-[11px] text-[var(--text-main)] outline-none';
const btn = 'hud-btn px-2.5 py-1 font-orbitron text-[10px] tracking-widest';

/** What was decided and why, so the same talk is not repeated. JARVIS can only propose; you approve. */
export function ProjectDecisions({ project }: { project: Project }) {
  const [text, setText] = useState('');
  const [why, setWhy] = useState('');
  const list = [...(project.decisions ?? [])].reverse();
  return (
    <div className="flex flex-col gap-2 font-mono-tech text-[11px]">
      {(project.decisionDrafts ?? []).map((d) => (
        <div key={d.id} className="border border-[var(--primary)] rounded-lg p-2 flex flex-col gap-1">
          <span className="text-[10px] tracking-widest text-[var(--primary)]">JARVIS PROPOSES A DECISION . NOT RECORDED UNTIL YOU APPROVE</span>
          <span className="text-[var(--text-main)]">{d.text}</span>
          {d.why && <span className="text-[var(--text-dim)]">because {d.why}</span>}
          <div className="flex gap-2"><button type="button" className={btn} onClick={() => approveDecision(project.id, d.id)}>RECORD</button><button type="button" className={btn} onClick={() => rejectDecision(project.id, d.id)}>REJECT</button></div>
        </div>
      ))}
      <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); if (addDecision(project.id, text, why)) { setText(''); setWhy(''); } }}>
        <input className={field} value={text} onChange={(e) => setText(e.target.value)} placeholder="a decision we made" aria-label="decision" maxLength={300} />
        <input className={field} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="why (optional)" aria-label="reason" maxLength={400} />
        <button type="submit" className={`${btn} self-end`} disabled={!text.trim()}>RECORD DECISION</button>
      </form>
      <span className="text-[10px] tracking-widest text-[var(--text-dim)]">DECISIONS ({list.length})</span>
      {list.length === 0 && <span className="text-[var(--text-dim)]">Nothing recorded yet.</span>}
      {list.map((d) => (
        <div key={d.id} className="flex gap-2 border-b border-[rgba(var(--primary-rgb),0.1)] pb-1">
          <span className="text-[var(--text-dim)] shrink-0 w-20">{d.at.slice(0, 10)}</span>
          <span className="flex-1 break-words text-[var(--text-main)]">{d.text}{d.why ? <span className="text-[var(--text-dim)]"> . because {d.why}</span> : null}</span>
          <button type="button" className="text-[var(--text-dim)] hover:text-[var(--alert)]" aria-label={`Remove decision ${d.text}`} onClick={() => removeDecision(project.id, d.id)}>remove</button>
        </div>
      ))}
    </div>
  );
}
