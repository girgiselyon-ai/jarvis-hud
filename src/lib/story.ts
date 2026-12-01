/** Story Mode: the stages of a build (prompt, context, plan, build, approval, PR) as one sequence.
 *  LIVE stories come from the real runner run and the real pull-request proposals. MOCK stories are labelled scripts used only when there is no run. */
export type StageStatus = 'done' | 'active' | 'waiting' | 'todo' | 'skipped';
export interface Uses { provider: string; skills: string[]; tools: string[]; plugins: string[] }
export interface StageState { id: string; label: string; status: StageStatus; detail: string; uses: Uses }
export interface Story { source: 'live' | 'mock'; scenario: string; goal: string; agent: string; provider: string; stages: StageState[]; active: number; step: number; maxSteps: number; waiting: boolean; done: boolean; halted: boolean; replay?: boolean }

export const STAGES = ['PROMPT', 'CONTEXT', 'PLAN', 'BUILD', 'APPROVAL', 'PR'] as const;
const noUse = (): Uses => ({ provider: '', skills: [], tools: [], plugins: [] });
const blank = (): StageState[] => STAGES.map((l) => ({ id: l.toLowerCase(), label: l, status: 'todo' as StageStatus, detail: '', uses: noUse() }));

interface RunLite { agent?: string; skills?: string[]; agentTools?: string[]; id?: string; goal?: string; status?: string; steps?: Array<{ kind?: string; text?: string; model?: string }>; maxSteps?: number; createdAt?: string; mode?: string; error?: string }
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
  const provOf = (xs: Array<{ model?: string }>) => { const m = [...xs].reverse().find((x) => x.model)?.model ?? ''; return m.includes('/') ? m.split('/')[0] : ''; };
  const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
  const sk = (run.skills ?? []).slice(0, 8);
  const lastProv = provOf(steps);
  const planSteps = steps.filter((s) => s.kind === 'write' && /^PLAN\.md/i.test(s.text ?? ''));
  st[1].uses = { provider: provOf(ctx) || lastProv, skills: sk, tools: uniq(ctx.map((s) => (s.kind === 'search' ? 'web search' : s.kind === 'fetch' ? 'web fetch' : 'mcp call'))), plugins: uniq(ctx.filter((s) => s.kind === 'mcp').map((s) => String(s.text ?? '').split('.')[0])) };
  st[2].uses = { provider: provOf(planSteps) || lastProv, skills: sk, tools: planned ? ['write file'] : [], plugins: [] };
  st[3].uses = { provider: provOf([...writes, ...k('review')]) || lastProv, skills: sk, tools: uniq([writes.length ? 'write file' : '', reviewed ? 'self-review' : '']), plugins: [] };
  st[4].uses = { provider: '', skills: [], tools: mine.length ? ['gh_propose'] : [], plugins: [] };
  st[5].uses = { provider: '', skills: [], tools: made.length ? ['GitHub pull request'] : [], plugins: [] };
  const waiting = pend.length > 0;
  const allDone = finished && (!mine.length || (!pend.length && (made.length > 0 || mine.every((p) => p.status !== 'pending_approval'))));
  st.forEach((s, i) => { if (i === 0) return; s.status = i < active ? 'done' : i === active ? (waiting && i === 4 ? 'waiting' : allDone || (finished && i === 3 && !mine.length) ? 'done' : 'active') : 'todo'; });
  if (finished && !mine.length) { st[4].status = 'skipped'; st[5].status = 'skipped'; }
  if (allDone && mine.length) { st[4].status = 'done'; st[5].status = made.length ? 'done' : 'skipped'; }
  if (halted) st[Math.min(active, 5)].status = 'todo';
  return { source: 'live', scenario: 'latest run', goal: String(run.goal ?? ''), agent: String(run.agent ?? ''), provider: lastProv, stages: st, active: finished && !mine.length ? 3 : active, step: steps.length, maxSteps: Number(run.maxSteps) || Math.max(steps.length, 1), waiting, done: allDone, halted };
}

/** The most recent run from the last 48 hours, or null. A running one wins. */
export function pickRun(runs: RunLite[], now = Date.now()): RunLite | null {
  const fresh = runs.filter((r) => r.createdAt && now - new Date(r.createdAt).getTime() < 48 * 3600 * 1000);
  if (!fresh.length) return null;
  return [...fresh].sort((a, b) => (b.status === 'running' ? 1 : 0) - (a.status === 'running' ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)))[0];
}

export interface Scenario { name: string; goal: string; maxSteps: number; agent: string; detail: [string, string, string, string, string, string]; uses: [Uses, Uses, Uses, Uses, Uses, Uses] }
const U = (provider: string, skills: string[], tools: string[], plugins: string[] = []): Uses => ({ provider, skills, tools, plugins });
export const SCENARIOS: Scenario[] = [
  { name: 'Invoicing SaaS', goal: 'Build a small invoicing SaaS: login, client list, invoice editor, PDF export', maxSteps: 14, agent: 'Builder',
    detail: ['prompt received and scoped', 'read the brief, looked up invoice numbering rules and a PDF library', 'PLAN.md: 5 pages, 9 files, data model for clients and invoices', 'writing auth, clients, invoice editor, PDF export, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'],
    uses: [U('', [], []), U('gemini', ['research-brief'], ['web search', 'web fetch'], ['docs-mcp']), U('groq', ['planning', 'data-model'], ['write file']), U('openrouter', ['react-ui', 'pdf-export'], ['write file', 'self-review']), U('', [], ['gh_propose']), U('', [], ['GitHub pull request'])] },
  { name: 'Dental clinic booking SaaS', goal: 'Build a booking SaaS for a dental clinic: calendar slots, SMS reminders, deposits', maxSteps: 16, agent: 'Builder',
    detail: ['prompt received and scoped', 'looked up slot-conflict handling, reminder timing and deposit rules', 'PLAN.md: calendar, patients, reminders, deposits, admin view', 'writing slot engine, booking form, reminder queue, deposit page, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'],
    uses: [U('', [], []), U('groq', ['research-brief'], ['web search', 'web fetch']), U('gemini', ['planning', 'scheduling'], ['write file']), U('openrouter', ['react-ui', 'sms-reminders'], ['write file', 'self-review'], ['calendar-mcp']), U('', [], ['gh_propose']), U('', [], ['GitHub pull request'])] },
  { name: 'Support triage SaaS', goal: 'Build a support-ticket triage SaaS: inbox, auto-labels, SLA timers, weekly report', maxSteps: 12, agent: 'Builder',
    detail: ['prompt received and scoped', 'read sample tickets and SLA conventions', 'PLAN.md: inbox, labels, SLA timers, report', 'writing inbox, labeler, timers, report page, then a self-review', 'WAITING: you must APPROVE the exact pull request hash', 'pull request opened on the sandbox repo'],
    uses: [U('', [], []), U('gemini', ['ticket-triage'], ['web search', 'mcp call'], ['helpdesk-mcp']), U('groq', ['planning', 'sla-rules'], ['write file']), U('openrouter', ['react-ui', 'report-charts'], ['write file', 'self-review']), U('', [], ['gh_propose']), U('', [], ['GitHub pull request'])] },
];

/** The timeline of one MOCK scenario, one frame per step. The approval gate holds for a few frames, then the story completes. */
export function mockFrames(sc: Scenario): Story[] {
  const n = sc.maxSteps;
  const cut = [1, 1 + Math.ceil(n * 0.2), 1 + Math.ceil(n * 0.35), n - 3];
  const frames: Story[] = [];
  const mk = (step: number, active: number, waiting: boolean, done: boolean): Story => {
    const stages = blank().map((s, i) => ({ ...s, detail: sc.detail[i], uses: sc.uses[i], status: (done ? 'done' : i < active ? 'done' : i === active ? (waiting ? 'waiting' : 'active') : 'todo') as StageStatus }));
    return { source: 'mock', scenario: sc.name, goal: sc.goal, agent: sc.agent, provider: sc.uses[Math.min(active, 5)].provider || sc.uses[3].provider, stages, active: done ? 5 : active, step, maxSteps: n, waiting, done, halted: false };
  };
  for (let s = 1; s <= n - 2; s++) frames.push(mk(s, s <= cut[0] ? 0 : s <= cut[1] ? 1 : s <= cut[2] ? 2 : 3, false, false));
  for (let i = 0; i < 4; i++) frames.push(mk(n - 2, 4, true, false));
  frames.push(mk(n - 1, 5, false, false));
  frames.push(mk(n, 5, false, true));
  return frames;
}

/** Replay of a real, finished (or running) run: one frame per recorded step, then the final state with the real pull-request outcome. */
export function replayFrames(run: RunLite, prs: PrLite[] = []): Story[] {
  const steps = run.steps ?? [];
  const out: Story[] = [];
  for (let k = 1; k < steps.length; k++) out.push({ ...storyFromRun({ ...run, status: 'running', steps: steps.slice(0, k) }, []), replay: true });
  const fin = storyFromRun(run, prs);
  const mine = prs.filter((p) => p.createdAt && run.createdAt && new Date(p.createdAt).getTime() >= new Date(run.createdAt).getTime());
  if (run.status === 'done' && mine.length) {
    out.push({ ...storyFromRun(run, [{ ...mine[0], status: 'pending_approval' }]), replay: true });
    out.push({ ...storyFromRun(run, [{ ...mine[0], status: 'pending_approval' }]), replay: true });
  }
  out.push({ ...fin, replay: true });
  if (!out.length) out.push({ ...fin, replay: true });
  return out;
}

/** One plain sentence per stage, shown in the bubble that follows the story from node to node. */
export const STAGE_EXPLAIN = [
  'JARVIS received your request and decided what the job is.',
  'The agent is reading and looking things up so it does not guess.',
  'The agent writes a short plan first (PLAN.md) before touching anything.',
  'The agent writes the files, then checks its own work.',
  'Anything that changes something real waits here for your APPROVE.',
  'After you approve, the pull request is opened. Nothing is sent before that.',
];
export const explainStage = (i: number, detail: string, provider?: string, waiting?: boolean, done?: boolean): string =>
  waiting ? 'Stopped on purpose: waiting for you to approve. ' + (detail ? detail : '')
  : done && i >= 5 ? 'The job is finished.' + (detail ? ' ' + detail : '')
  : `${STAGE_EXPLAIN[i] ?? ''}${provider && i > 0 && i < 4 ? ` Brain used: ${provider}.` : ''}${detail ? ` Now: ${detail}` : ''}`;

interface StepLite { label: string; detail: string; status: string }
/** The story of one chat prompt, built from the real activity trace (request, memory, tools, route, reply). Nothing here is scripted. */
export function storyFromActivity(query: string, steps: StepLite[], thinking: boolean): Story {
  const has = (re: RegExp) => steps.some((s) => re.test(s.label));
  const replied = has(/^Reply composed/);
  const errored = has(/^Error/);
  const routed = has(/^(Route|Mock brain|Local brain)/);
  const memo = has(/^Memory recalled/) || has(/^Tool:/);
  const tools = steps.filter((s) => /^Tool:/.test(s.label));
  const st = blank();
  let active = 0;
  if (memo) active = 1;
  if (routed) active = 2;
  if (routed && thinking) active = 3;
  if (replied) active = 3;
  st[0] = { ...st[0], status: 'done', detail: query.slice(0, 90) };
  st[1].detail = steps.find((s) => /^Memory recalled/.test(s.label))?.detail ?? 'no lookups yet';
  if (tools.length) st[1].detail += `; ${tools.length} tool call(s): ${tools.map((t) => t.label.replace('Tool: ', '')).join(', ')}`;
  const route = steps.find((s) => /^(Route|Mock brain|Local brain)/.test(s.label));
  st[2].detail = route ? `${route.label}${route.detail ? ' . ' + route.detail : ''}` : 'choosing the brain';
  st[3].detail = replied ? (steps.find((s) => /^Reply composed/.test(s.label))?.detail ?? 'reply composed') : errored ? 'stopped by an error' : 'composing the reply';
  st[4].detail = 'chat replies need no approval; actions ask separately'; st[5].detail = 'not used for chat';
  st.forEach((s, i) => { if (i === 0) return; s.status = i < active ? 'done' : i === active ? (replied ? 'done' : errored ? 'todo' : 'active') : 'todo'; });
  if (replied) { st[4].status = 'skipped'; st[5].status = 'skipped'; }
  const prov = (route?.detail ?? '').split(':')[0];
  st[2].uses = { provider: prov, skills: [], tools: [], plugins: [] };
  st[1].uses = { provider: '', skills: [], tools: tools.length ? tools.map((t) => t.label.replace('Tool: ', '')) : ['memory'], plugins: [] };
  return { source: 'live', scenario: 'chat prompt', goal: query, agent: 'JARVIS', provider: prov, stages: st, active, step: steps.length, maxSteps: Math.max(steps.length, 4), waiting: false, done: replied, halted: errored && !replied };
}

/** Narration phrasing pools: Elyon asked that JARVIS never sounds like a fixed script.
 *  Each step kind has several honest variants; the caller passes the step's stable id
 *  as seed so consecutive steps rotate through the pool instead of repeating one line.
 *  Every variant still says only what the step records. */
const NARR = {
  received: [
    'Request received. Reading it now.',
    'On it, sir. Give me a moment.',
    'Heard you loud and clear. Looking into it.',
    'Understood. Processing that now.',
    'Got it. Let me take a look.',
  ],
  memory: [
    'Checking memory for context.',
    'Let me see what I already know about this.',
    'Pulling up what memory has on this.',
    'Looking through my notes first.',
  ],
  localDown: [
    'The local brain did not answer. Falling back to the cloud chain.',
    'No reply from the local brain. Switching to the cloud.',
    'Local brain is quiet. Moving to the cloud chain.',
  ],
  local: [
    'Using your local brain.',
    'Your local brain is taking this one.',
    'Staying local for this, sir.',
  ],
  mock: [
    'No real model answered. This reply comes from the mock brain.',
    'Heads up, sir: no live brain responded, so the mock brain is answering.',
    'The brain chain is unreachable. This answer is simulated, not real.',
  ],
  fallback: [
    'The first brain failed, so I switched to a fallback.',
    'Primary brain dropped out. A backup took over.',
    'That brain did not hold up. I moved to the next one in line.',
  ],
  error: [
    'Something went wrong. Nothing was done.',
    'That did not go through. Nothing changed on my side.',
    'An error stopped that step. Nothing was touched.',
  ],
  reply: [
    'Reply ready.',
    'Done, sir. Answer is up.',
    'Here is what I have for you.',
    'Answer composed.',
  ],
} as const;

/** Random pick, never the same pool line twice in a row (Elyon: the fixed script got annoying). */
const lastPick = new Map<string, number>();
const pick = (key: string, pool: readonly string[]): string => {
  let i = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && lastPick.get(key) === i) i = (i + 1) % pool.length;
  lastPick.set(key, i);
  return pool[i];
};

/** One short spoken/visible sentence for a trace step. Says what is happening, never claims more than the step records. */
export function narrateStep(label: string, detail: string): string {
  if (/^Request received/.test(label)) return pick('received', NARR.received);
  if (/^Memory recalled/.test(label)) return pick('memory', NARR.memory);
  if (/^Local brain unreachable/.test(label)) return pick('localDown', NARR.localDown);
  if (/^Local brain/.test(label)) return pick('local', NARR.local);
  if (/^Mock brain/.test(label)) return pick('mock', NARR.mock);
  if (/^Route/.test(label)) {
    if (/DEEP/.test(label)) return pick('routeDeep', ['I chose the deep brain for this.', 'This one gets the deep brain, sir.', 'Deep thinking engaged for this.']);
    return pick('routeStd', ['I chose the standard brain for this.', 'The standard brain handles this.', 'Standard brain is enough here.']);
  }
  if (/^Fallback/.test(label)) return pick('fallback', NARR.fallback);
  if (/^Tool:/.test(label)) {
    const tool = label.replace('Tool: ', '').replace(/_/g, ' ');
    if (/warn|fail|denied/i.test(detail)) return pick('toolFail', [`Calling ${tool}. It did not complete.`, `Tried ${tool}. It did not go through.`, `${tool} was called but failed to finish.`]);
    return pick('tool', [`Calling ${tool}.`, `Using ${tool} now.`, `Let me run ${tool}.`]);
  }
  if (/^Error/.test(label)) return pick('error', NARR.error);
  if (/^Reply composed/.test(label)) return pick('reply', NARR.reply);
  return '';
}

/** The automatic opening story (LIVE: latest run, or the mock fallback when no run exists).
 *  Only an automatic story is guarded against replaying on remount; a user-picked REPLAY or MOCK always plays. */
export const isAutoStory = (scn: string): boolean => scn === 'live';

/** Frame to show when a story mounts: an automatic story that already played once jumps to its completed
 *  frame (finished state, no replay); anything user-initiated starts from the beginning. */
export const initialFrameIndex = (scn: string, alreadyPlayed: boolean, frameCount: number): number =>
  isAutoStory(scn) && alreadyPlayed ? Math.max(0, frameCount - 1) : 0;

/** Voice narration is session-scoped: which activity steps were already spoken, so a finished run is
 *  never read out again on remount or when returning to Home. */
export const spokenSlice = (spokenCount: number, stepCount: number): [number, number] => {
  const from = stepCount < spokenCount ? 0 : spokenCount;
  return [from, stepCount];
};
