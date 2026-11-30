/** Story Mode: the stages of a build (prompt, context, plan, build, approval, PR) as one sequence.
 *  LIVE stories come from the real runner run and the real pull-request proposals. MOCK stories are labelled scripts used only when there is no run. */
export type StageStatus = 'done' | 'active' | 'waiting' | 'todo' | 'skipped';
export interface StageState { id: string; label: string; status: StageStatus; detail: string }
export interface Story { source: 'live' | 'mock'; scenario: string; goal: string; stages: StageState[]; active: number; step: number; maxSteps: number; waiting: boolean; done: boolean; halted: boolean }

export const STAGES = ['PROMPT', 'CONTEXT', 'PLAN', 'BUILD', 'APPROVAL', 'PR'] as const;
const blank = (): StageState[] => STAGES.map((l) => ({ id: l.toLowerCase(), label: l, status: 'todo' as StageStatus, detail: '' }));

interface RunLite { id?: string; goal?: string; status?: string; steps?: Array<{ kind?: string; text?: string }>; maxSteps?: number; createdAt?: string; mode?: string; error?: string }
interface PrLite { status?: string; createdAt?: string; title?: string; repo?: string }

/** Build the story of one real run. `prs` are the real pull-request proposals; only ones created after the run started count. */
export function storyFromRun(run: RunLite, prs: PrLite[] = []): Story {
  const steps = run.steps ?? [];
  const k = (x: string) => steps.filter((s) => s.kind === x);
  const ctx = steps.filter((s) => s.kind === 'search' || s.kind === 'fetch' || s.kind === 'mcp');
  const planned = steps.some((s) => s.kind === 'write' && /^PLAN\.md/i.test(s.text ?? ''));
  const writes = k('write').filter((s) => !/^PLAN\.md/i.test(s.text ?? ''));
  const reviewed = k('review').length > 0;
  const finished = run.status === 'done';
  const halted = run.status === 'failed' || run.status === 'stopped';
  const since = run.createdAt ? new Date(run.createdAt).getTime() : 0;
  const mine = prs.filter((p) => p.createdAt && new Date(p.createdAt).getTime() >= since);
  const pend = mine.filter((p) => p.status === 'pending_approval');
  const made = mine.filter((p) => p.status === 'done' || p.status === 'mock_done');
  const st = blank();
  st[0] = { ...st[0], status: 'done', detail: String(run.goal ?? '').slice(0, 90) };
  let active = 0;
  if (steps.length) active = 1;
  if (planned || writes.length || reviewed) active = Math.max(active, 2);
  if (writes.length || reviewed) active = 3;
  if (finished) active = 3;
  if (finished && mine.length) active = pend.length ? 4 : made.length ? 5 : 4;
  st[1].detail = ctx.length ? `${ctx.length} lookup(s): ${[...new Set(ctx.map((s) => s.kind))].join(', ')}` : 'no lookups yet';
  st[2].detail = planned ? 'PLAN.md written' : 'not written yet';
  st[3].detail = `${writes.length} file(s) written${reviewed ? ', self-review done' : ''}`;
  st[4].detail = pend.length ? `${pend.length} proposal(s) waiting for your APPROVE` : mine.length ? 'decided' : 'no approval needed for this run';
  st[5].detail = made.length ? `${made.length} pull request(s) opened` : 'none';
  const waiting = pend.length > 0;
  const allDone = finished && (!mine.length || (!pend.length && (made.length > 0 || mine.every((p) => p.status !== 'pending_approval'))));
  st.forEach((s, i) => { if (i === 0) return; s.status = i < active ? 'done' : i === active ? (waiting && i === 4 ? 'waiting' : allDone || (finished && i === 3 && !mine.length) ? 'done' : 'active') : 'todo'; });
  if (finished && !mine.length) { st[4].status = 'skipped'; st[5].status = 'skipped'; }
  if (allDone && mine.length) { st[4].status = 'done'; st[5].status = made.length ? 'done' : 'skipped'; }
  if (halted) st[Math.min(active, 5)].status = 'todo';
  return { source: 'live', scenario: 'latest run', goal: String(run.goal ?? ''), stages: st, active: finished && !mine.length ? 3 : active, step: steps.length, maxSteps: Number(run.maxSteps) || Math.max(steps.length, 1), waiting, done: allDone, halted };
}

/** The most recent run from the last 48 hours, or null. A running one wins. */
export function pickRun(runs: RunLite[], now = Date.now()): RunLite | null {
  const fresh = runs.filter((r) => r.createdAt && now - new Date(r.createdAt).getTime() < 48 * 3600 * 1000);
  if (!fresh.length) return null;
  return [...fresh].sort((a, b) => (b.status === 'running' ? 1 : 0) - (a.status === 'running' ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)))[0];
}

export interface Scenario { name: string; goal: string; maxSteps: number; detail: [string, string, string, string, string, string] }
export const SCENARIOS: Scenario[] = [
  { name: 'Invoicing SaaS', goal: 'Build a small invoicing SaaS: login, client list, invoice editor, PDF export', maxSteps: 14, detail: ['prompt received and scoped', 'read the brief, looked up invoice numbering rules and a PDF library', 'PLAN.md: 5 pages, 9 files, data model for clients and invoices', 'writing auth, clients, invoice editor, PDF export, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'] },
  { name: 'Dental clinic booking SaaS', goal: 'Build a booking SaaS for a dental clinic: calendar slots, SMS reminders, deposits', maxSteps: 16, detail: ['prompt received and scoped', 'looked up slot-conflict handling, reminder timing and deposit rules', 'PLAN.md: calendar, patients, reminders, deposits, admin view', 'writing slot engine, booking form, reminder queue, deposit page, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'] },
  { name: 'Support triage SaaS', goal: 'Build a support-ticket triage SaaS: inbox, auto-labels, SLA timers, weekly report', maxSteps: 12, detail: ['prompt received and scoped', 'read sample tickets and SLA conventions', 'PLAN.md: inbox, labels, SLA timers, report', 'writing inbox, labeler, timers, report page, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'] },
];

/** The timeline of one MOCK scenario, one frame per step. The approval gate holds for a few frames, then the story completes. */
export function mockFrames(sc: Scenario): Story[] {
  const n = sc.maxSteps;
  const cut = [1, 1 + Math.ceil(n * 0.2), 1 + Math.ceil(n * 0.35), n - 3];
  const frames: Story[] = [];
  const mk = (step: number, active: number, waiting: boolean, done: boolean): Story => {
    const stages = blank().map((s, i) => ({ ...s, detail: sc.detail[i], status: (done ? 'done' : i < active ? 'done' : i === active ? (waiting ? 'waiting' : 'active') : 'todo') as StageStatus }));
    return { source: 'mock', scenario: sc.name, goal: sc.goal, stages, active: done ? 5 : active, step, maxSteps: n, waiting, done, halted: false };
  };
  for (let s = 1; s <= n - 2; s++) frames.push(mk(s, s <= cut[0] ? 0 : s <= cut[1] ? 1 : s <= cut[2] ? 2 : 3, false, false));
  for (let i = 0; i < 4; i++) frames.push(mk(n - 2, 4, true, false));
  frames.push(mk(n - 1, 5, false, false));
  frames.push(mk(n, 5, false, true));
  return frames;
}
