import { reportResult } from '../lib/toast';
import { publishInbox } from '../lib/inboxStore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { appendMessage, authHeaders, dueSteps, getActiveProject, getSyncStatus, listProjects, listRegistry, proposeLearned, subscribeProjects } from '../lib/projects';
import { usePendingRun } from '../lib/launcher';
import { continueAfterBrowser, continueAfterDecision, continueAfterGwDecision } from '../lib/jarvis';
import { logTerminal } from '../lib/store';
import { useSyncExternalStore } from 'react';
import { ApprovalCard } from './ApprovalCard';
import { archiveSuggestions, reviewDue } from '../lib/projectReview';
import { LocalApprovals, useLocalApprovals } from './LocalApprovals';

interface Item { text?: string; id: string; type: string; title: string; detail: string; at: string; hash?: string; where: string; endpoint?: string; body?: Record<string, unknown> }
interface Reminder { id: string; text: string; at: string; status: string; source: string; firedAt: string | null }
interface Inbox { total: number; counts: Record<string, number>; items: Item[]; notices: Array<{ at: string; type: string; detail: string }>; reminders?: { due: Reminder[]; upcoming: Reminder[] } }

const LABEL: Record<string, string> = {
  device: 'DEVICE', drive: 'DRIVE', pull_request: 'PULL REQUEST', core_memory: 'CORE MEMORY',
  wiki: 'WIKI', restore: 'RESTORE', spend: 'SPEND', registry: 'REGISTRY', agent_run: 'AGENT RUN', gworkspace: 'GOOGLE', media: 'MEDIA', usage: 'USAGE',
};
const ORDER = ['device', 'drive', 'pull_request', 'restore', 'spend', 'core_memory', 'wiki', 'gworkspace', 'registry', 'agent_run', 'media', 'usage'];
const EMPTY: Inbox = { total: 0, counts: {}, items: [], notices: [] };
const SEEN_KEY = 'jarvis.inbox.seen';

/** Ids already announced, so a waiting item is written to the terminal log once, not every poll. */
function readSeen(): Set<string> | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) return null;
    return new Set(JSON.parse(raw) as string[]);
  } catch { return new Set(); }
}
function writeSeen(ids: Set<string>): void {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...ids].slice(-200))); } catch { /* private mode */ }
}

/** The approved Google action's result, shown where the button was pressed. Content stays on his screen; the model never sees it. */
function GwResultCard({ title, result, data, ok = true, onClose }: { title: string; result: string; data: any; ok?: boolean; onClose: () => void }) {
  const d = data && typeof data === 'object' ? data : null;
  const msgs: any[] = Array.isArray(d?.messages) ? d.messages : [];
  const events: any[] = Array.isArray(d?.events) ? d.events : [];
  const isRead = d && typeof d.body === 'string';
  return (
    <div className={`border ${ok ? 'border-[var(--primary)]' : 'border-[var(--alert)]'} rounded-lg p-2 font-mono-tech text-[10px] flex flex-col gap-1 bg-[rgba(var(--primary-rgb),0.06)]`}>
      <div className="flex items-center justify-between gap-2">
        <b className={ok ? 'text-[var(--primary)]' : 'text-[var(--alert)]'}>{ok ? 'DONE' : 'FAILED'} . {title}</b>
        <button type="button" className="hud-btn px-2 py-0.5 text-[9px]" onClick={onClose}>DISMISS</button>
      </div>
      <span className="text-[var(--text-main)]">{result}</span>
      {msgs.map((m, i) => (
        <span key={i} className="text-[var(--text-dim)] break-all">{i + 1}. <b className="text-[var(--text-main)]">{String(m.subject ?? '(no subject)')}</b> — {String(m.from ?? '')} <span className="opacity-60">{String(m.date ?? '')}</span></span>
      ))}
      {events.map((e, i) => (
        <span key={i} className="text-[var(--text-dim)] break-all">{i + 1}. <b className="text-[var(--text-main)]">{String(e.summary ?? '(no title)')}</b> — {String(e.start ?? '').slice(0, 16).replace('T', ' ')}{e.location ? ` . ${String(e.location)}` : ''}</span>
      ))}
      {isRead && (
        <>
          <span className="text-[var(--text-dim)] break-all">from {String(d.from ?? '')} . {String(d.date ?? '')}</span>
          <b className="text-[var(--text-main)] break-all">{String(d.subject ?? '')}</b>
          <pre className="whitespace-pre-wrap break-all text-[var(--text-main)] max-h-64 overflow-y-auto">{String(d.body ?? '').slice(0, 4000)}</pre>
          {Array.isArray(d.attachments) && d.attachments.length > 0 && <span className="text-[var(--text-dim)]">attachments: {d.attachments.join(', ')}</span>}
        </>
      )}
      {d && !msgs.length && !events.length && !isRead && <pre className="whitespace-pre-wrap break-all text-[var(--text-dim)]">{JSON.stringify(d, null, 1).slice(0, 2000)}</pre>}
    </div>
  );
}

const ago = (iso: string): string => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return !iso || Number.isNaN(m) ? '' : m < 1 ? 'just now' : m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
};

async function log(scope: string, detail: string): Promise<void> {
  try {
    await fetch('/api/network', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'log_settings_save', scope, detail: detail.slice(0, 150) }) });
  } catch { /* logging never blocks a decision */ }
}

/** Bell + drawer: everything waiting for your decision, from the queues that already exist. Approvals repeat the owning panel's exact body. */
export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Inbox>(EMPTY);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [gwResult, setGwResult] = useState<{ title: string; result: string; data: unknown; ok?: boolean } | null>(null);
  const pendRun = usePendingRun();
  const regItems = useSyncExternalStore(subscribeProjects, listRegistry);
  const draftItems = regItems.filter((i) => i.status !== 'approved');
  const drafts = draftItems.length;
  const dueReminders = data.reminders?.due ?? [];
  const upcomingReminders = data.reminders?.upcoming ?? [];
  const local = useLocalApprovals();
  useSyncExternalStore(subscribeProjects, listProjects);
  const [dayTick, setDayTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setDayTick((n) => n + 1), 300000); return () => clearInterval(t); }, []);
  const dueNow = dueSteps();
  const reviewNow = listProjects().some((p) => (p.status ?? 'active') === 'active') && (reviewDue() || archiveSuggestions().length > 0);
  void dayTick;
  const total = data.total + (pendRun ? 1 : 0) + drafts + dueReminders.length + local.count + dueNow.length + (reviewNow ? 1 : 0);

  // A new plan draft or project memory proposal announces itself once, like the registry drafts.
  const toldDue = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(dueNow.map((d) => `${d.step.id}-${d.step.due}-${d.state}`));
    if (toldDue.current === null) { toldDue.current = ids; return; }
    let added = false;
    for (const d of dueNow) { const k = `${d.step.id}-${d.step.due}-${d.state}`; if (toldDue.current.has(k)) continue; toldDue.current.add(k); added = true; logTerminal(`STEP ${d.state.toUpperCase()}: ${d.projectName} . ${d.step.title}`, 'warn'); }
    if (added) { setFresh(true); window.setTimeout(() => setFresh(false), 12000); }
  }, [dueNow.length, dayTick]);
  const knownLocal = useRef<Set<string> | null>(null);
  useEffect(() => {
    const keys = new Map<string, string>([...local.drafts.map((p) => [`plan-${p.id}-${p.planDraft!.at}`, `PLAN DRAFT . ${p.name}`] as [string, string]), ...local.proposals.map((q) => [q.id, `PROJECT MEMORY . ${q.projectName}`] as [string, string]), ...local.decisions.map(({ p, d }) => [d.id, `DECISION . ${p.name}`] as [string, string])]);
    if (knownLocal.current === null) { knownLocal.current = new Set(keys.keys()); return; }
    let added = false;
    for (const [k, label] of keys) { if (!knownLocal.current.has(k)) { knownLocal.current.add(k); added = true; logTerminal(`APPROVAL WAITING: ${label}`, 'warn'); } }
    if (added) { setFresh(true); window.setTimeout(() => setFresh(false), 12000); }
  }, [local.drafts, local.proposals, local.decisions]);

  // A new registry draft (skill/plugin/agent JARVIS just created, or one added by hand) announces itself once,
  // the moment it appears, not when the drawer happens to open.
  const knownDrafts = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(draftItems.map((i) => i.id));
    if (knownDrafts.current === null) { knownDrafts.current = ids; return; }
    for (const it of draftItems) {
      if (knownDrafts.current.has(it.id)) continue;
      logTerminal(`APPROVAL WAITING: REGISTRY . new ${it.kind} "${it.name}" is a draft`, 'warn');
      setFresh(true);
      window.setTimeout(() => setFresh(false), 12000);
    }
    knownDrafts.current = ids;
  }, [draftItems]);

  const seen = useRef<Set<string> | null>(null);
  const announcedThisSession = useRef<Set<string>>(new Set());
  // In-flight guard: two overlapping polls must never render the same peeked run twice
  //  (seen once on the recovery path - the confirm lands after the render, so the second
  //  poll peeked the same still-unconfirmed run). One announcement pass at a time.
  const announceBusy = useRef(false);
  const [fresh, setFresh] = useState(false);
  const load = useCallback(async () => {
    try {
      // no-store: a cached inbox is a pending approval nobody sees.
      const r = await fetch('/api/companion?inbox=1', { headers: authHeaders(), cache: 'no-store' });
      if (!r.ok) throw new Error();
      const j = (await r.json()) as Inbox;
      setData(j);
      publishInbox(j.items);
      setErr('');
      // Finished runs announce themselves into chat here, on the same poll: no message from him needed.
      // Two-phase: peek, render, then confirm - so a lost render never loses the announcement.
      // Gated on 'synced': appending before the chat store's first remote pull would be overwritten
      // by hydration (that race ate one announcement once).
      if (getSyncStatus() === 'synced' && !announceBusy.current) {
        announceBusy.current = true;
        try {
          const rr = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'run_announce' }) });
          if (rr.ok) {
            const { runResults } = (await rr.json()) as { runResults?: Array<{ id: string; status: string; goal: string; title: string; saved: string; error: string }> };
            const fresh = (runResults ?? []).filter((run) => run.id && !announcedThisSession.current.has(run.id));
            for (const run of fresh) {
              const line = run.status === 'done'
                ? `[RUN FINISHED] ${run.goal}: "${run.title}". ${run.saved}`.trim()
                : `[RUN FAILED] ${run.goal}: ${run.error || 'unknown error'}`;
              appendMessage('jarvis', line, 'system');
              logTerminal(`${run.status === 'done' ? 'RUN FINISHED' : 'RUN FAILED'} // ${run.goal}`, run.status === 'done' ? 'info' : 'alert');
              announcedThisSession.current.add(run.id);
            }
            if (fresh.length) {
              await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'run_announced', ids: fresh.map((run) => run.id) }) });
            }
          }
        } catch { /* inbox above still works; an unconfirmed announcement retries on the next poll */ }
        finally { announceBusy.current = false; }
      }
      // New waiting item: one line in the terminal log and a pulse on the bell. The first load only seeds.
      if (seen.current === null) seen.current = readSeen() ?? new Set(j.items.map((i) => i.id));
      let added = 0;
      for (const it of j.items) {
        if (seen.current.has(it.id)) continue;
        seen.current.add(it.id);
        added++;
        logTerminal(`APPROVAL WAITING: ${LABEL[it.type] ?? it.type} . ${it.title}`, 'warn');
      }
      if (added) { setFresh(true); window.setTimeout(() => setFresh(false), 12000); }
      writeSeen(seen.current);
    } catch { setErr('inbox link unavailable'); }
  }, []);
  useEffect(() => {
    const onGw = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.title) setGwResult({ title: String(d.title), result: String(d.result ?? ''), data: d.data ?? null }); };
    window.addEventListener('jarvis:gw-result', onGw);
    return () => window.removeEventListener('jarvis:gw-result', onGw);
  }, []);
  useEffect(() => {
    void load();
    // 10s, and only while the tab is visible: a card queued by a tool call must not wait for REFRESH.
    const t = setInterval(() => { if (!document.hidden) void load(); }, 10000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('jarvis:inbox-refresh', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); window.removeEventListener('jarvis:inbox-refresh', onFocus); };
  }, [load]);

  // A newly due reminder announces itself once: terminal line, bell pulse, and a browser notification when allowed.
  const toldReminders = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(dueReminders.map((r) => r.id));
    if (toldReminders.current === null) { toldReminders.current = ids; return; }
    for (const r of dueReminders) {
      if (toldReminders.current.has(r.id)) continue;
      logTerminal(`REMINDER DUE: ${r.text}`, 'warn');
      setFresh(true);
      window.setTimeout(() => setFresh(false), 12000);
      try { if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('JARVIS reminder', { body: r.text }); } catch { /* ignore */ }
    }
    toldReminders.current = ids;
  }, [dueReminders]);

  const [notifPerm, setNotifPerm] = useState(() => { try { return typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'; } catch { return 'unsupported'; } });
  const askNotif = async (): Promise<void> => {
    try { setNotifPerm(await Notification.requestPermission()); } catch { /* ignore */ }
  };
  const dismissReminder = async (id: string): Promise<void> => {
    setBusy(id);
    try {
      await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'reminder_dismiss', id }) });
      await load();
    } finally { setBusy(''); }
  };

  const decide = async (it: Item, approve: boolean): Promise<void> => {
    if (!it.endpoint || !it.body) return;
    setBusy(it.id);
    const body: Record<string, unknown> = approve ? it.body : it.body.action === 'approve' ? { action: 'reject', id: it.body.id, hash: it.body.hash } : { ...it.body, approve: false };
    try {
      const r = await fetch(it.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(String(j.error ?? 'refused')); reportResult(`NOT done: ${it.title} (${String(j.error ?? 'refused').slice(0, 80)})`, false); if (it.type === 'gworkspace') setGwResult({ title: it.title, result: String(j.error ?? 'refused'), data: null, ok: false }); }
      else {
        setErr('');
        await log('inbox', `${approve ? 'approved' : 'rejected'} ${it.type} ${it.id}`);
        reportResult(approve ? `Approved and done: ${it.title}${j.result ? ` (${String(j.result).slice(0, 80)})` : ''}` : `Rejected, nothing was done: ${it.title}`);
        // Google results come back in the decision response: pin them here, where he pressed the button.
        if (approve && it.type === 'gworkspace' && j.result) setGwResult({ title: it.title, result: String(j.result), data: j.data ?? null });
        if (it.type === 'gworkspace') continueAfterGwDecision(`${it.title}`, approve);
        else if (approve && it.type === 'device' && it.title === 'Device: browser_read' && typeof it.body.id === 'string') void continueAfterBrowser(it.body.id);
        else continueAfterDecision(`${it.title}`, approve);
      }
    } catch { setErr('request failed'); reportResult(`NOT done: ${it.title} (request failed)`, false); }
    setBusy('');
    await load();
  };

  /** Wrong routing: this fact belongs to the open project. The Core proposal is dropped (not recorded) and a project proposal takes its place. */
  const moveToProject = async (it: Item): Promise<void> => {
    const proj = getActiveProject();
    if (!proj || !it.text || !it.endpoint) return;
    if (!proposeLearned(it.text, proj.id)) { reportResult('NOT moved: the project already has this, or too many proposals are waiting.', false); return; }
    try {
      const r = await fetch(it.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'core_decide', id: it.id, approve: false }) });
      if (!r.ok) throw new Error('refused');
      reportResult(`Moved to project ${proj.name}: it waits for your approval in the bell.`);
    } catch { reportResult('Project proposal created, but the Core proposal could not be dropped: reject it yourself.', false); }
    await load();
  };

  const decideRef = useRef(decide);
  decideRef.current = decide;
  const itemsRef = useRef(data.items);
  itemsRef.current = data.items;
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { id?: string; approve?: boolean } | undefined;
      const it = itemsRef.current.find((x) => x.id === d?.id);
      if (it) void decideRef.current(it, d?.approve === true);
    };
    window.addEventListener('jarvis:inbox-decide', on);
    return () => window.removeEventListener('jarvis:inbox-decide', on);
  }, []);

  const groups = ORDER.filter((t) => data.items.some((i) => i.type === t));

  return (
    <>
      <button
        type="button"
        id="notifBell"
        onClick={() => { setOpen((v) => !v); void load(); }}
        aria-expanded={open}
        aria-label={`notifications, ${total} waiting`}
        title={`Waiting for approval: ${Object.entries(data.counts).map(([k, v]) => `${LABEL[k] ?? k} ${v}`).join(", ") || "nothing"}`}
        className={`hud-btn px-2 py-1 font-mono-tech text-[11px] tracking-widest ${total > 0 ? 'active' : ''} ${fresh ? 'animate-pulse' : ''}`}
      >
        NOTIFY {total > 0 ? <b className="text-[var(--alert)]">{total}</b> : '0'}
      </button>

      {open && createPortal(
        <div className="fixed inset-0 z-40" role="dialog" aria-label="notifications">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="absolute right-0 top-0 h-full w-[min(430px,94vw)] bg-[#05070d] border-l border-[rgba(var(--primary-rgb),0.35)] p-3.5 overflow-y-auto flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">NOTIFICATIONS</span>
              <div className="flex items-center gap-2">
                <button type="button" className="hud-btn px-2 py-0.5 text-[10px]" onClick={() => void load()}>REFRESH</button>
                <button type="button" className="hud-btn px-2 py-0.5 text-[10px]" onClick={() => setOpen(false)}>CLOSE</button>
              </div>
            </div>
            <div className="font-mono-tech text-[10px] text-[var(--text-dim)]">Waiting for your decision: {data.total + local.count}. Every approval here sends exactly what the owning panel would send, hash included; if an item changed it is refused.</div>
            {err && <div className="font-mono-tech text-[10px] text-[var(--alert)]">{err}</div>}
            {gwResult && <GwResultCard title={gwResult.title} result={gwResult.result} data={gwResult.data} ok={gwResult.ok !== false} onClose={() => setGwResult(null)} />}

            {pendRun && (
              <div className="border border-[var(--accent)] rounded-lg p-2 font-mono-tech text-[10px] flex flex-col gap-1">
                <b className="text-[var(--accent)]">AGENT RUN</b>
                <span>{pendRun.item.name} wants to send to {pendRun.provider} (est ${pendRun.estUsd ?? '?'})</span>
                <span className="text-[var(--text-dim)]">approve it in the chat panel, where the exact text is shown</span>
                <a href="#home" className="hud-btn px-2 py-0.5 w-max" onClick={() => setOpen(false)}>OPEN</a>
              </div>
            )}
            <LocalApprovals bare noServer onOpen={() => setOpen(false)} />
            {reviewNow && (
              <div className="border border-[rgba(var(--primary-rgb),0.3)] rounded-lg p-2 font-mono-tech text-[10px] flex flex-col gap-1" data-review-due>
                <b className="text-[var(--primary)]">WEEKLY REVIEW</b>
                <span>{reviewDue() ? 'A week passed since your last review.' : ''}{archiveSuggestions().length ? ` ${archiveSuggestions().length} idle project(s) could be archived.` : ''} Computed from your own records.</span>
                <button type="button" className="hud-btn px-2 py-0.5 w-max" onClick={() => { try { sessionStorage.setItem('jarvis_open_review', '1'); } catch { /* private mode */ } window.dispatchEvent(new Event('jarvis:open-review')); window.location.hash = 'work/projects'; setOpen(false); }}>OPEN REVIEW</button>
              </div>
            )}
            {dueNow.length > 0 && (
              <section className="flex flex-col gap-1" data-due-steps>
                <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">DUE STEPS <span className="text-[var(--text-dim)]">({dueNow.length})</span></div>
                {dueNow.slice(0, 8).map((d) => (
                  <div key={`${d.projectId}-${d.step.id}`} className="border border-[rgba(var(--primary-rgb),0.22)] rounded-lg px-2 py-1.5 font-mono-tech text-[10px] flex items-center gap-2">
                    <span className={d.state === 'overdue' ? 'text-[var(--danger)] font-bold' : 'text-[var(--alert)] font-bold'}>{d.state === 'overdue' ? 'OVERDUE' : d.state === 'today' ? 'TODAY' : 'SOON'}</span>
                    <span className="flex-1 break-words text-[var(--text-main)]">{d.step.title} <span className="text-[var(--text-dim)]">. {d.projectName} . {d.step.due}</span></span>
                    <button type="button" className="hud-btn px-2 py-0.5" onClick={() => { window.location.hash = 'work/projects'; setOpen(false); }}>OPEN</button>
                  </div>
                ))}
              </section>
            )}
            {drafts > 0 && (
              <div className="border border-[rgba(var(--primary-rgb),0.3)] rounded-lg p-2 font-mono-tech text-[10px] flex flex-col gap-1">
                <b className="text-[var(--primary)]">REGISTRY</b>
                <span>{drafts} item(s) still DRAFT (skills, agents or plugins). DRAFTS cannot run until you approve them.</span>
                <a href="#agents" className="hud-btn px-2 py-0.5 w-max" onClick={() => setOpen(false)}>OPEN</a>
              </div>
            )}

            {groups.length === 0 && !pendRun && drafts === 0 && local.count === 0 && dueNow.length === 0 && !reviewNow && <div className="font-mono-tech text-[11px] text-[var(--text-dim)]">Nothing is waiting. </div>}

            {groups.map((t) => (
              <section key={t} className="flex flex-col gap-1.5">
                <div className="font-mono-tech text-[10px] tracking-widest text-[var(--primary)]">{LABEL[t] ?? t.toUpperCase()} <span className="text-[var(--text-dim)]">({data.counts[t]})</span></div>
                {data.items.filter((i) => i.type === t).map((it) => (
                  <ApprovalCard key={it.id} kind={LABEL[it.type] ?? it.type} title={it.title} age={ago(it.at)} detail={it.detail} hash={it.hash} busy={busy === it.id}
                    onOpen={() => { window.location.hash = it.where; setOpen(false); }} onApprove={() => void decide(it, true)} onReject={() => void decide(it, false)}
                    extra={it.type === 'core_memory' && it.text && getActiveProject() ? <button type="button" className="hud-btn px-2 py-0.5" title="This is about the open project, not about me" onClick={() => void moveToProject(it)}>MOVE TO PROJECT</button> : undefined} />
                ))}
              </section>
            ))}

            {(dueReminders.length > 0 || upcomingReminders.length > 0) && (
              <section className="flex flex-col gap-1">
                <div className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)] flex items-center justify-between">
                  <span>REMINDERS</span>
                  {notifPerm === 'default' && <button type="button" className="hud-btn px-1.5 py-0.5 text-[9px]" title="Let the browser pop a notification when a reminder fires while the HUD is open" onClick={() => void askNotif()}>ENABLE ALERTS</button>}
                </div>
                {dueReminders.map((r) => (
                  <div key={r.id} className="border border-[var(--accent)] rounded-lg px-2 py-1.5 font-mono-tech text-[10px] flex items-center gap-2">
                    <span className="text-[var(--accent)] font-bold">DUE</span>
                    <span className="text-[var(--text-main)] flex-1 break-words">{r.text}</span>
                    <span className="text-[var(--text-dim)]">{ago(r.firedAt ?? r.at)}</span>
                    <button type="button" disabled={busy === r.id} className="hud-btn px-2 py-0.5" onClick={() => void dismissReminder(r.id)}>DISMISS</button>
                  </div>
                ))}
                {upcomingReminders.map((r) => (
                  <div key={r.id} className="border border-[rgba(var(--primary-rgb),0.25)] rounded-lg px-2 py-1.5 font-mono-tech text-[10px] flex items-center gap-2">
                    <span className="text-[var(--text-dim)]">{r.at.slice(5, 16).replace('T', ' ')}</span>
                    <span className="text-[var(--text-main)] flex-1 break-words">{r.text}</span>
                    <button type="button" disabled={busy === r.id} className="hud-btn px-2 py-0.5" onClick={() => void dismissReminder(r.id)}>DISMISS</button>
                  </div>
                ))}
              </section>
            )}

            {data.notices.length > 0 && (
              <section className="flex flex-col gap-1">
                <div className="font-mono-tech text-[10px] tracking-widest text-[var(--text-dim)]">NOTICES</div>
                {data.notices.map((n, i) => (
                  <div key={`${n.at}-${i}`} className="font-mono-tech text-[10px] text-[var(--text-dim)]">
                    <span className="text-[var(--text-main)]">{n.type.replace(/_/g, ' ').toUpperCase()}</span> {n.detail} <span className="opacity-60">{ago(n.at)}</span>
                  </div>
                ))}
              </section>
            )}
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}
