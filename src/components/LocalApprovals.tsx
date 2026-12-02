import { useSyncExternalStore } from 'react';
import { adoptPlanDraft, approveDecision, approveProposal, authHeaders, rejectDecision, discardPlanDraft, listProjects, listProposals, rejectProposal, restoreProposal, subscribeProjects, takeProposal } from '../lib/projects';
import { reportResult } from '../lib/toast';
import { INBOX_LABEL, requestDecision, useInboxItems } from '../lib/inboxStore';
import { logTerminal } from '../lib/store';
import { ApprovalCard } from './ApprovalCard';

const ago = (iso: string): string => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return !iso || Number.isNaN(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

/** Everything inside the projects that waits for the user: memory proposals and plan drafts. Same approve/reject as the owning panels. */
export function useLocalApprovals() {
  const proposals = useSyncExternalStore(subscribeProjects, listProposals);
  const projects = useSyncExternalStore(subscribeProjects, listProjects);
  const drafts = projects.filter((p) => p.planDraft && p.planDraft.steps.length > 0);
  const decisions = projects.flatMap((p) => (p.decisionDrafts ?? []).map((d) => ({ p, d })));
  return { proposals, drafts, decisions, count: proposals.length + drafts.length + decisions.length };
}

/** Wrong routing: this fact is about the user, not the project. It becomes a Core proposal he still approves. */
async function moveToCore(id: string): Promise<void> {
  const p = takeProposal(id);
  if (!p) return;
  try {
    const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'core_propose', kind: 'add', text: p.text, category: 'general', importance: 3 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw new Error(String(j.error ?? 'refused'));
    reportResult('Moved to Core memory: it now waits for your approval in the bell.');
  } catch (e) {
    restoreProposal(p);
    reportResult(`NOT moved, it is still a project proposal (${e instanceof Error ? e.message.slice(0, 60) : 'failed'})`, false);
  }
}

export function LocalApprovals({ bare = false, onOpen, noServer = false }: { bare?: boolean; onOpen?: () => void; noServer?: boolean }) {
  const { proposals, drafts, decisions, count: localCount } = useLocalApprovals();
  const server = useInboxItems().filter(() => !noServer);
  const count = localCount + server.length;
  if (count === 0) return bare ? null : <div className="font-mono-tech text-[10px] text-[var(--text-dim)] p-1">Nothing is waiting for your approval.</div>;
  const go = (hash: string) => { window.location.hash = hash; onOpen?.(); };
  return (
    <div className="flex flex-col gap-1.5" data-local-approvals>
      <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">{noServer ? 'PROJECTS' : 'WAITING'} <span className="text-[var(--text-dim)]">({count})</span></div>
      {server.map((it) => (
        <ApprovalCard key={`srv-${it.id}`} kind={INBOX_LABEL[it.type] ?? it.type.toUpperCase()} title={it.title} age={ago(it.at)} detail={it.detail} hash={it.hash}
          onOpen={() => go(it.where)} onApprove={() => requestDecision(it.id, true)} onReject={() => requestDecision(it.id, false)} />
      ))}
      {drafts.map((p) => (
        <ApprovalCard key={`plan-${p.id}`} kind="PLAN DRAFT" title={p.name} age={ago(p.planDraft!.at)} risk="low" approveLabel="ADOPT PLAN"
          detail={`${p.planDraft!.steps.length} steps. Not active until you adopt it.`}
          onOpen={() => go('work/projects')}
          onApprove={() => { adoptPlanDraft(p.id); logTerminal(`PLAN ADOPTED: ${p.name.toUpperCase()}`, 'info'); }}
          onReject={() => { discardPlanDraft(p.id); logTerminal(`PLAN DISCARDED: ${p.name.toUpperCase()}`, 'info'); }}>
          <div className="flex flex-col text-[var(--text-main)]">{p.planDraft!.steps.slice(0, 6).map((x, i) => <span key={x.id}>{i + 1}. {x.title}</span>)}</div>
        </ApprovalCard>
      ))}
      {decisions.map(({ p, d }) => (
        <ApprovalCard key={`dec-${d.id}`} kind="DECISION" title={p.name} age={ago(d.at)} risk="low" approveLabel="RECORD" detail={`${d.text}${d.why ? ` (because ${d.why})` : ''}`}
          onOpen={() => go('work/projects')} onApprove={() => { approveDecision(p.id, d.id); }} onReject={() => rejectDecision(p.id, d.id)} />
      ))}
      {proposals.map((q) => (
        <ApprovalCard key={q.id} kind="PROJECT MEMORY" title={q.projectName} age={ago(q.at)} risk="low" detail={q.text}
          onOpen={() => go('work/projects')} onApprove={() => { approveProposal(q.id); }} onReject={() => rejectProposal(q.id)}
          extra={<button type="button" className="hud-btn px-2 py-0.5" title="This is about me, not this project" onClick={() => void moveToCore(q.id)}>MOVE TO CORE</button>} />
      ))}
    </div>
  );
}
