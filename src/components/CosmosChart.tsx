import { useCallback, useEffect, useRef, useState } from 'react';
import { addRenderer } from '../lib/frameLoop';
import { JarvisCore, useJarvisState } from './JarvisCore';
import { authHeaders } from '../lib/projects';
import { useActivity } from '../lib/activity';
import { CommandConsole } from './CommandConsole';
import { renderArcCore } from '../lib/renderers';
import { listRegistry, listProjects, listProposals } from '../lib/projects';
import { ViewSwitch } from './ViewSwitch';
import { PlanetOrbit } from './PlanetOrbit';
import { buildCosmos, planetsFromGraph, type Cosmos, type CosmosFacts } from '../lib/cosmoNodes';
import { LocalApprovals } from './LocalApprovals';

import { PlanetFileList } from './PlanetFileList';
import { CosmosChat } from './CosmosChat';
import { orbitSlot, type Planet } from '../lib/planets';
import { useOrbitClock } from '../lib/orbit';
import { useHiddenPlanets } from '../lib/planetPrefs';
import { STAGES, explainStage, initialFrameIndex, isAutoStory, narrateStep, pickRun, replayFrames, storyFromActivity, storyFromRun, type Story } from '../lib/story';
import { say } from '../lib/lockvoice';

// Tone names are visual only: 'mock' is the violet used for an ACTIVE (in-progress) stage, kept from the old palette name.
type Tone = 'live' | 'mock' | 'off' | 'draft' | 'wait';
interface Node { id: string; name: string; kind: 'provider' | 'agent' | 'task' | 'activity' | 'system' | 'stage' | 'run' | 'trace'; tone: Tone; r: number; speed: number; phase: number; raw: any }
interface TaskLite { id: string; goal: string; status: string; provider?: string; agentName?: string | null; steps?: unknown[]; usedUsd?: number; maxUsd?: number }

const COLORS: Record<Tone, string> = { live: '#3dff9a', mock: '#a78bfa', off: '#5b5670', draft: '#8b86a8', wait: '#ffb020' };

// Session-scoped story guards: a finished automatic story is shown in its completed state, never replayed,
// and already-spoken narration is never spoken again on remount or when returning to Home.
let narrSeenId = 0;
let narrSpokenId = 0;
let autoStoryPlayed = false;
const STATE_LABEL: Record<string, string> = {
  no_credential: 'NO KEY', disabled: 'OFF', credential_failed: 'KEY FAILED', ready: 'LIVE READY',
};
export const KIND = { agent: '#b79aff', skill: '#facc15', mcp: '#22d3ee' };
export const PROV_PALETTE = ['#fb923c', '#f5c542', '#22d3ee', '#5b6bff', '#b79aff', '#fdba74'];
const provSeen = new Map<string, string>();
export const provColor = (id: string): string => { const k = String(id).toLowerCase(); if (!provSeen.has(k)) provSeen.set(k, PROV_PALETTE[provSeen.size % PROV_PALETTE.length]); return provSeen.get(k) as string; };
const ago = (iso?: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
/** Which planet a node notice lands on: the dot shows where something just happened. */
const PLANET_NODE: Array<[string, string]> = [['sys:drive', 'files'], ['sys:core', 'memory'], ['sys:device', 'devices'], ['sys:approvals', 'governance'], ['sys:brain', 'providers'], ['sys:plugins', 'tools']];
const LIVE = ['queued', 'running'];

/** The newest trace becomes a chain of small nodes on an inner ring: each event the server really recorded for that prompt. */
const TRACE_RING = 0.62;
const TRACE_MAX = 12;
const TRACE_STEP_TONE = (e: any): Tone => (e.ok === false || e.step === 'error' ? 'wait' : e.mock === true ? 'mock' : 'live');
function buildTraceNodes(traces: any[], selId?: string | null): Node[] {
  const fresh = traces.filter((t) => t && Date.now() - new Date(t.updatedAt ?? 0).getTime() < 600000);
  const t = selId ? (traces.find((x) => x && x.id === selId) ?? fresh[0]) : fresh[0];
  if (!t || !Array.isArray(t.events)) return [];
  return t.events.slice(-TRACE_MAX).map((e: any, i: number) => ({
    id: `trace:${i}`, name: String(e.step), kind: 'trace' as const, tone: TRACE_STEP_TONE(e),
    r: TRACE_RING, speed: 0.00009, phase: (i / TRACE_MAX) * Math.PI * 2 + 2.1,
    raw: { event: e, trace: t },
  }));
}

// Which cosmos node(s) a notice/audit entry concerns.
function noticeTargets(e: { type?: string; target?: string; detail?: string }): string[] {
  const t = String(e.type ?? ''), tgt = String(e.target ?? '');
  if (t.startsWith('drive_')) return ['sys:drive'];
  if (t.startsWith('device_') || t.startsWith('command_')) return ['sys:device'];
  if (t.startsWith('gh_') || t.startsWith('pr_')) return ['sys:github'];
  if (t.startsWith('core_')) return ['sys:core'];
  if (t.startsWith('wiki_')) return ['sys:wiki'];
  if (t.startsWith('brain_') || t.startsWith('mock_') || t.startsWith('ladder_') || t.startsWith('vision_')) return ['sys:brain', ...(tgt ? [tgt] : [])];
  if (t.startsWith('media_')) return tgt ? [tgt] : []; // provider-level media events carry the provider id as target
  if (t.startsWith('web_search')) { const d = String(e.detail ?? ''); const out = ['sys:web']; if (/tavily/i.test(d)) out.push('tavily'); if (/gemini/i.test(d)) out.push('gemini'); return out; }
  if (t.startsWith('run_')) return ['sys:runner', ...(tgt ? [`run:${tgt}`] : [])];
  return [];
}

const themeRgb = (): [number, number, number] => {
  const v = getComputedStyle(document.body).getPropertyValue('--primary-rgb') || '157,107,255';
  const a = v.split(',').map((x) => parseInt(x, 10));
  return [a[0] || 0, a[1] || 0, a[2] || 0];
};

export function CosmosChart({ big = false, full = false }: { big?: boolean; full?: boolean }) {
  big = big || full;
  const fullRef = useRef(full);
  fullRef.current = full;
  const mouse = useRef({ x: 0, y: 0, sx: 0, sy: 0 });
  const act = useActivity();
  const bigRef = useRef(big);
  // The full-screen cosmos is the dense web: all four shells, the job and system nodes, the trace chain.
  // Only the small panel keeps the two-shell version.
  bigRef.current = big || full;
  const actNodes = useRef<Node[]>([]);
  const cv = useRef<HTMLCanvasElement>(null);
  const nodes = useRef<Node[]>([]);
  const busy = useRef(false);
  const selRef = useRef<string | null>(null);
  const screen = useRef<Array<{ id: string; x: number; y: number }>>([]);
  const arcRef = useRef<HTMLCanvasElement | null>(null);
  const coreState = useJarvisState();
  const cam = useRef({ z: 1, fx: 0, fy: 0 });
  const [sel, setSel] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskLite[]>([]);
  const [list, setList] = useState<Node[]>([]);
  const [planets, setPlanets] = useState<Planet[]>([]);
  const [planetView, setPlanetView] = useState(true);
  // The planets are HTML on top of this canvas: a canvas label that lands on one of them is a collision the canvas
  // cannot see, so the same orbit clock that places them is read here and their boxes are kept clear.
  const orbitPhase = useOrbitClock();
  const hiddenPlanets = useHiddenPlanets();
  const planetBoxesRef = useRef<Array<{ x: number; y: number }>>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [status, setStatus] = useState('loading');
  const [storyOn, setStoryOn] = useState(true);
  const [scn, setScn] = useState<string>('live');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [runList, setRunList] = useState<any[]>([]);
  const prsRef = useRef<any[]>([]);
  const runsRef = useRef<any[]>([]);
  const [story, setStory] = useState<Story | null>(null);
  const [tick, setTick] = useState(0);
  const [liveVer, setLiveVer] = useState(0);
  const liveRef = useRef<Story | null>(null);
  const storyRef = useRef<Story | null>(null);
  storyRef.current = story;
  const stageNodes = useRef<Node[]>([]);
  const [narrate, setNarrate] = useState(() => { try { return localStorage.getItem('jarvis_narrate') !== 'off'; } catch { return true; } });
  const [narrLine, setNarrLine] = useState('');
  // A chat prompt starts its own live story from the real activity trace, for 5 minutes after the last one.
  const chatStory = (): Story | null => (act.query && (act.thinking || (act.lastRunAt && Date.now() - new Date(act.lastRunAt).getTime() < 300000)) ? storyFromActivity(act.query, act.steps, act.thinking) : null);
  const [focusRun, setFocusRun] = useState('');
  // Server-side chat trace (metadata only) + brain audit tail: what the system really did per prompt.
  const tracesRef = useRef<any[]>([]);
  // 3D view: drag rotates the brain (ry left/right, rx up/down); idle 30s -> slow spin; double-click resets.
  const viewRef = useRef({ ry: 0, rx: 0, lastInteract: -1e15 });
  // Control center: sector zoom (double-click a ring label), health halo, live pulses, reload hook for STOP.
  const sectorRef = useRef<number | null>(null);
  const labelHitRef = useRef<Array<{ x: number; y: number; w: number; h: number; r: number }>>([]);
  const healthRef = useRef<{ overall: string; at: number } | null>(null);
  const liveAgentsRef = useRef<Set<string>>(new Set());
  const liveRunsRef = useRef<Set<string>>(new Set());
  const reloadRef = useRef<() => void>(() => {});
  // A story finishing in front of the user: the stage ring closes and flashes green (done) or red (failed/stopped). Only a live transition flashes, never a story that was already finished.
  const endFlash = useRef<{ key: string; done: boolean; halted: boolean; kind: 'ok' | 'bad' | null; at: number }>({ key: '', done: false, halted: false, kind: null, at: 0 });
  // D: a fresh notice pulses its node for 60s. E: the scrubber picks which trace the ring shows.
  const noticePulseRef = useRef<Map<string, number>>(new Map());
  const [selTrace, setSelTrace] = useState<string | null>(null);
  const selTraceRef = useRef<string | null>(null);
  // F: per-provider avg latency measured from real trace candidate_attempt events.
  const provLatencyRef = useRef<Map<string, number>>(new Map());
  // G: right-click quick-actions menu on a node.
  const [ctxMenu, setCtxMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // H: voice commands for the camera, in the user's language (auto = browser language; override cycles AR/EN).
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceHeard, setVoiceHeard] = useState('');
  const voiceRecRef = useRef<any>(null);
  const [voiceLang, setVoiceLang] = useState<string>(() => { try { return localStorage.getItem('jarvis_cosmos_voice_lang') ?? 'auto'; } catch { return 'auto'; } });
  const companionPost = async (body: Record<string, unknown>) => fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(0);
  const [traces, setTraces] = useState<any[]>([]);
  const auditsRef = useRef<Array<{ at: string; type: string; target: string; detail: string }>>([]);
  const focusedStory = (): Story | null => {
    if (!focusRun) return null;
    const r = (runsRef.current as any[]).find((x) => x.id === focusRun);
    return r ? storyFromRun(r as any, prsRef.current as any) : null;
  };
  const liveNow = (): Story | null => chatStory() ?? focusedStory() ?? liveRef.current;
  const autoInit = useRef(false);
  // Narration tracks activity steps by their stable id, not by count: remounting
  // (leaving Home and coming back) never re-shows or re-speaks a finished step.
  useEffect(() => {
    const fresh = act.steps.filter((s) => s.id > narrSeenId);
    if (fresh.length) narrSeenId = fresh[fresh.length - 1].id;
    const lines = fresh.map((x) => ({ x, line: narrateStep(x.label, x.detail) })).filter((y) => y.line);
    if (lines.length) setNarrLine(lines[lines.length - 1].line);
    const toSpeak = act.steps.filter((s) => s.id > narrSpokenId);
    if (toSpeak.length) narrSpokenId = toSpeak[toSpeak.length - 1].id;
    const speak = toSpeak.map((x) => ({ x, line: narrateStep(x.label, x.detail) })).filter((y) => y.line && !/^Reply composed/.test(y.x.label)).map((y) => y.line).join(' ');
    if (narrate && storyOn && bigRef.current && speak) say(speak);
  }, [act.steps]);
  const framesFor = (): Story[] => {
    if (scn.startsWith('r:')) { const r = runsRef.current.find((x) => x.id === scn.slice(2)); if (r) return replayFrames(r, prsRef.current); }
    return []; // no scripted scenarios: only a real run or a replay of one
  };

  const select = (id: string | null) => {
    selRef.current = id;
    setSel(id);
  };

  // Manual zoom on top of the click-to-focus camera: mouse wheel or voice command.
  const [, setUz] = useState(1);
  const uzRef = useRef(1);
  const zoomBy = useCallback((f: number) => {
    setUz((v) => { const n = Math.min(3, Math.max(0.5, v * f)); uzRef.current = n; return n; });
  }, []);
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2); };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  useEffect(() => {
    if (!bigRef.current) { actNodes.current = []; return; }
    const st = act.steps.slice(-5);
    actNodes.current = st.map((x, i) => ({
      id: 'act:' + x.id, name: x.label.slice(0, 14), kind: 'activity' as const, raw: x, tone: x.status === 'warn' ? 'draft' : 'live',
      r: 1.0, speed: 0.00007, phase: Math.PI + (i / 6) * Math.PI * 2,
    }));
    nodes.current = [...nodes.current.filter((n) => n.kind !== 'activity'), ...actNodes.current];
  }, [act.steps]);

  useEffect(() => {
    if (!bigRef.current) return;
    stageNodes.current = storyOn ? STAGES.map((l, i) => ({ id: 'stage:' + i, name: `${i + 1} ${l}`, kind: 'stage' as const, tone: 'off' as Tone, raw: { idx: i }, r: 0.44, speed: 0, phase: -Math.PI / 2 + (i / STAGES.length) * Math.PI * 2 })) : [];
    nodes.current = [...nodes.current.filter((n) => n.kind !== 'stage'), ...stageNodes.current];
    setList(nodes.current);
    if (!storyOn) { setStory(null); if (selRef.current?.startsWith('stage:')) select(null); }
  }, [storyOn]);
  useEffect(() => {
    if (!storyOn) return;
    if (scn === 'live' && liveNow()) { setStory(liveNow()); return; }
    const frames = framesFor();
    if (!frames.length) { setStory(null); return; } // nothing ran yet: the panel says so instead of pretending
    if (isAutoStory(scn)) {
      if (!autoInit.current) {
        autoInit.current = true;
        const start = initialFrameIndex(scn, autoStoryPlayed, frames.length);
        if (start !== tick) { setTick(start); setStory(frames[start]); return; }
      }
      if (tick >= frames.length - 1) autoStoryPlayed = true;
    }
    setStory(frames[Math.min(tick, frames.length - 1)]);
  }, [storyOn, scn, tick, liveVer, act.steps, act.thinking, act.lastRunAt]);
  useEffect(() => {
    if (!storyOn || paused || (scn === 'live' && liveNow())) return;
    const len = framesFor().length;
    if (!len) return;
    const iv = ((window as any).__storyMs ?? 2200) / speed;
    const holdAtEnd = scn.startsWith('r:') || isAutoStory(scn);
    const t = setInterval(() => setTick((x) => (x + 1 >= len + (holdAtEnd ? 0 : 3) ? (holdAtEnd ? len - 1 : 0) : x + 1)), iv);
    return () => clearInterval(t);
  }, [storyOn, scn, liveVer, paused, speed]);
  useEffect(() => {
    if (!story || !storyOn) return;
    select(story.done ? null : 'stage:' + story.active);
  }, [story?.active, story?.done, story?.source, storyOn]);

  useEffect(() => {
    const load = async () => {
      try {
        const [n, t] = await Promise.all([
          fetch('/api/network', { headers: authHeaders() }).then((r) => r.json()),
          fetch('/api/tasks', { headers: authHeaders() }).then((r) => r.json()),
        ]);
        const pl = n.providers ?? [];
        const al = t.agents ?? [];
        const provs: Node[] = pl.map((p: any, i: number) => ({
          id: p.id, name: p.name, kind: 'provider' as const,
          raw: { ...p, connect: p.state === 'no_credential' || p.state === 'credential_failed' ? { place: 'settings/providers', label: 'ENTER KEY' } : undefined },
          tone: !p.policy.enabled ? 'off' : p.state === 'ready' ? 'live' : 'off',
          r: bigRef.current ? 0.46 : 0.52, speed: 0.00018, phase: (i / Math.max(1, pl.length)) * Math.PI * 2,
        }));
        const ags: Node[] = al.map((a: any, i: number) => ({
          id: 'agent:' + a.id, name: a.name, kind: 'agent' as const, raw: a,
          tone: a.status === 'approved' ? 'live' : 'draft', r: bigRef.current ? 0.72 : 0.84, speed: -0.00011, phase: (i / Math.max(1, al.length)) * Math.PI * 2 + 0.6,
        }));
        busy.current = (t.tasks ?? []).some((x: any) => LIVE.includes(x.status));
        liveAgentsRef.current = new Set((t.tasks ?? []).filter((x: any) => LIVE.includes(x.status)).map((x: any) => String(x.agentName ?? '')).filter(Boolean));
        const tl: any[] = (t.tasks ?? []).slice(0, 6);
        const tks: Node[] = bigRef.current ? tl.map((x, i) => ({
          id: 'task:' + x.id, name: String(x.goal).replace(/^\[routine: [^\]]*\]\s*/, '').slice(0, 14), kind: 'task' as const, raw: x,
          tone: LIVE.includes(x.status) ? 'live' : 'draft', r: 1.0, speed: 0.00007, phase: (i / Math.max(1, tl.length + 5)) * Math.PI * 2 + 0.2,
        })) : [];
        let sys: Node[] = [];
        let rnRuns: any[] = [];
        let ghProps: any[] = [];
        if (bigRef.current) {
          const J = async (u: string, init?: RequestInit) => fetch(u, { headers: authHeaders(), ...init }).then((r) => r.json()).catch(() => null);
          const post = (action: string) => J('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action }) });
          const [ws, ds, da, dv, rn, mc, gh, cm, kn, wk, lm, tr, au] = await Promise.all([
            J('/api/companion?webstatus=1'), J('/api/companion?drivestatus=1'), J('/api/companion?driveactions=1'), J('/api/companion'),
            J('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'run_list' }) }), post('mcp_list'), post('gh_list'), post('core_list'), post('know_list'), post('wiki_list'), post('limits_get'),
            post('trace_list'), J('/api/network?audit=1&types=brain_,mock_,ladder_,vision_,run_,media_,web_search&limit=12'),
          ]);
          healthRef.current = lm?.smoke ? { overall: String(lm.smoke.overall), at: lm.smoke.at } : null;
          tracesRef.current = tr?.traces ?? []; auditsRef.current = au?.entries ?? [];
          // F: average candidate_attempt ms per provider over the stored real traces.
          const acc = new Map<string, { s: number; n: number }>();
          for (const t2 of tracesRef.current) for (const e of (t2?.events ?? [])) {
            if (e?.step === 'candidate_attempt' && e?.provider && typeof e?.ms === 'number') {
              const a = acc.get(e.provider) ?? { s: 0, n: 0 }; a.s += e.ms; a.n += 1; acc.set(e.provider, a);
            }
          }
          provLatencyRef.current = new Map([...acc].map(([k, v]) => [k, Math.round(v.s / v.n)]));
          // D: map the newest audit notices to the node they concern; pulse it for a minute.
          for (const e of auditsRef.current.slice(0, 12)) {
            const at = new Date(e.at ?? 0).getTime();
            if (!at || Date.now() - at > 60000) continue;
            for (const id of noticeTargets(e)) noticePulseRef.current.set(id, at + 60000);
          }
          setTraces(tracesRef.current);
          const servers: any[] = mc?.servers ?? [];
          const reg = listRegistry();
          const skills = reg.filter((x) => x.kind === 'skill'), plugins = reg.filter((x) => x.kind === 'plugin');
          const runs: any[] = rn?.runs ?? [];
          liveRunsRef.current = new Set(runs.filter((x: any) => LIVE.includes(x.status)).map((x: any) => String(x.id)));
          rnRuns = runs; ghProps = gh?.proposals ?? [];
          const devs: any[] = (dv?.devices ?? []).filter((d: any) => !d.revoked);
          const pendDrive = (Array.isArray(da) ? da : da?.actions ?? []).filter((x: any) => x.status === 'pending_approval').length;
          const pendProj = listProposals().length + listProjects().filter((x) => x.planDraft && x.planDraft.steps.length > 0).length;
          const pendDev = (dv?.commands ?? []).filter((x: any) => x.status === 'pending_approval' || x.status === 'pending').length;
          const mk = (id: string, name: string, tone: Tone, raw: any): Omit<Node, 'phase' | 'r' | 'speed'> => ({ id: 'sys:' + id, name, kind: 'system', tone, raw });
          const wikiPend = (wk?.proposals ?? []).length + (wk?.pages ?? []).filter((x: any) => x.status === 'draft').length, corePend = (cm?.proposals ?? []).length, ghPend = (gh?.proposals ?? []).filter((x: any) => x.status === 'pending_approval').length, draftSkills = skills.filter((x) => x.status === 'draft').length + reg.filter((x) => x.kind === 'agent' && x.status === 'draft').length;
          const offServers = servers.filter((x: any) => x.mode !== 'live').length;
          const noKey = pl.filter((p: any) => p.state === 'no_credential' || p.state === 'credential_failed').length;
          const items = [
            mk('drive', 'Drive', ds?.connected ? 'live' : 'off', { approvals: pendDrive ? { count: pendDrive, place: 'library/files', label: 'FILES' } : undefined, connect: ds?.connected ? undefined : { place: 'settings/companion', label: 'CONNECT GOOGLE' }, title: 'GOOGLE DRIVE', rows: [['status', ds?.connected ? `LIVE . ${ds.email}` : 'NOT CONNECTED'], ['scope', 'only the JARVIS folder (drive.file)'], ['auto-create', ds?.autoCreate ? 'ON (create only, never overwrite)' : 'OFF, every write asks'], ['waiting', `${pendDrive} Drive action(s) need your approval`]] }),
            mk('skills', `Skills ${skills.length}`, skills.length ? 'live' : 'off', { approvals: draftSkills ? { count: draftSkills, place: 'library/helpers', label: 'HELPERS' } : undefined, title: 'SKILLS LIBRARY', rows: [['total', `${skills.length} (${skills.filter((x) => x.status === 'approved').length} approved, ${skills.filter((x) => x.needs).length} need something)`], ['run', 'only when you start them']] }),
            mk('plugins', `MCP ${servers.length}`, servers.some((x) => x.mode === 'live' && x.allow.length) ? 'live' : servers.length ? 'off' : plugins.length ? 'draft' : 'off', { connect: offServers ? { place: 'library/tools', label: 'CONNECT MCP' } : undefined, title: 'MCP SERVERS AND PLUGINS', rows: [['servers', servers.length ? servers.map((x) => `${x.name} (${x.mode.toUpperCase()}, ${x.allow.length} allowed)`).join(', ') : 'none added yet'], ['library entries', `${plugins.length} listed, ${plugins.filter((x) => x.needs).length} need a client or runner`], ['rule', 'no tool runs until you allow it; stdio servers cannot run here']] }),
            mk('core', `Core ${(cm?.entries ?? []).length}`, (cm?.entries ?? []).length ? 'live' : 'off', { approvals: corePend ? { count: corePend, place: 'library/memory', label: 'MEMORY' } : undefined, title: 'CORE MEMORY', rows: [['entries', `${(cm?.entries ?? []).length}/100 (${(cm?.entries ?? []).filter((x: any) => x.category === 'personal').length} personal, ${(cm?.entries ?? []).filter((x: any) => x.category === 'general').length} general)`], ['shared with AI', `${(cm?.entries ?? []).filter((x: any) => x.share).length}`], ['proposals waiting', `${(cm?.proposals ?? []).length}`], ['rule', 'JARVIS proposes only, you approve']] }),
            mk('knowledge', `Know ${(kn?.docs ?? []).length}`, (kn?.docs ?? []).length ? 'live' : 'off', { title: 'CORE KNOWLEDGE', rows: [['documents', `${(kn?.docs ?? []).length}/10`], ['stored', `${((kn?.docs ?? []).reduce((n: number, d: any) => n + d.chars, 0)).toLocaleString('en')} characters in Drive JARVIS/knowledge`], ['sections', [...new Set((kn?.docs ?? []).map((d: any) => d.section))].join(', ') || 'none'], ['rule', 'JARVIS gets 2 passages per search, as data']] }),
            mk('wiki', `Wiki ${(wk?.pages ?? []).length}`, (wk?.pages ?? []).length ? 'live' : 'off', { approvals: wikiPend ? { count: wikiPend, place: 'library/wiki', label: 'WIKI' } : undefined, title: 'JARVIS WIKI', rows: [['pages', `${(wk?.pages ?? []).filter((x: any) => x.status === 'approved').length} approved, ${(wk?.pages ?? []).filter((x: any) => x.status === 'draft').length} draft`], ['edits waiting', `${(wk?.proposals ?? []).length}`], ['links', `${(wk?.pages ?? []).reduce((n: number, x: any) => n + x.links.length, 0)}`], ['rule', 'new pages are drafts, edits need your approval']] }),
            mk('github', `PRs ${(gh?.proposals ?? []).filter((x: any) => x.status === 'pending_approval').length}`, gh?.mode === 'LIVE' && (gh?.repos ?? []).length ? 'live' : 'off', { approvals: ghPend ? { count: ghPend, place: 'work/pr', label: 'PULL REQUESTS' } : undefined, title: 'GITHUB PULL REQUESTS', rows: [['status', gh?.mode === 'LIVE' ? 'LIVE . token on the server' : 'NOT CONNECTED, no token yet'], ['allowed repos', (gh?.repos ?? []).length ? (gh.repos as string[]).join(', ') : 'none yet (add in AGENTS > PULL REQUESTS)'], ['waiting for your approval', String((gh?.proposals ?? []).filter((x: any) => x.status === 'pending_approval').length)], ['rule', 'you approve the exact hash . branch and PR only . never merges']] }),
            mk('health', lm?.smoke ? `Health ${String(lm.smoke.overall).toUpperCase()}` : 'Health', lm?.smoke ? (lm.smoke.overall === 'green' ? 'live' : 'wait') : 'off', { title: 'HEALTH . LIMITS . RISK', rows: [['smoke test', lm?.smoke ? `${String(lm.smoke.overall).toUpperCase()} at ${new Date(lm.smoke.at).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo' })}` : 'not run yet (PROVIDERS tab)'], ...(lm?.providers ?? []).map((p: any) => [p.label, `${p.state}, ${p.today} calls today${p.errors429 ? `, ${p.errors429} limit hits` : ''}${p.reqLeft !== null ? `, ${p.reqLeft} left` : ''}`]), ['risk levels', 'READ auto . WRITE, money and deletion need your APPROVE']] }),
            mk('summary', 'Summary', t?.digest?.enabled ? 'live' : 'off', { title: 'MORNING SUMMARY', rows: [['status', t?.digest?.enabled ? `ON . daily at ${t.digest.at}` : 'OFF (switch on in ROUTINES)'], ['last', (t?.digests ?? [])[0] ? `${t.digests[0].day}: ${String(t.digests[0].text).split('\n')[0]}` : 'none yet'], ['rule', 'plain facts from your own records, no model call']] }),
            mk('web', 'Web', ws?.enabled === false || ws?.mode !== 'live' ? 'off' : 'live', { title: 'WEB SEARCH AND FETCH', rows: [['status', ws?.enabled === false ? 'OFF in Settings' : ws?.mode === 'live' ? 'LIVE . Tavily' : 'OFF, no key'], ['daily caps', `${ws?.dailySearchCap ?? 30} searches, ${ws?.dailyFetchCap ?? 60} page reads`]] }),
            mk('runner', `Jobs ${runs.filter((x) => x.status === 'running').length}`, runs.some((x) => x.status === 'running') ? 'live' : 'draft', { title: 'RUNNER JOBS', rows: [['running', String(runs.filter((x) => x.status === 'running').length)], ['recent', `${runs.filter((x) => x.status === 'done').length} done, ${runs.filter((x) => x.status === 'failed').length} failed`], ['last', runs[0] ? `${runs[0].goal.slice(0, 60)} (${runs[0].status})` : 'none yet']] }),
            mk('device', 'Device', devs.length ? 'live' : 'off', { approvals: pendDev ? { count: pendDev, place: 'settings/companion', label: 'COMPANION' } : undefined, title: 'DEVICE COMPANION', rows: [['paired', `${devs.length} device(s)`], ['last seen', devs[0]?.lastSeen ? ago(devs[0].lastSeen) : 'never'], ['rule', 'every action needs your APPROVE of the exact payload']] }),
            mk('approvals', `Waiting ${pendDrive + pendDev + pendProj}`, pendDrive + pendDev + pendProj ? 'live' : 'draft', { approvals: pendProj ? { count: pendProj, place: 'work/projects', label: 'PROJECTS' } : undefined, title: 'APPROVALS PENDING', rows: [['Drive', String(pendDrive)], ['device', String(pendDev)], ['projects (plans, memory)', String(pendProj)], ['note', 'approve or reject them in FILES / COMPANION']] }),
            mk('brain', 'Brain', pl.some((p: any) => p.state === 'ready') ? 'live' : 'off', { connect: noKey ? { place: 'settings/providers', label: 'ENTER KEY' } : undefined, title: 'BRAIN AND FALLBACK', rows: [['main', 'Google Gemini'], ['fallback', 'every Gemini model in order, then the ladder in PROVIDERS in the order you saved (Groq sits where you put it). A missing key is skipped, a local provider is skipped from the cloud (logged).'], ['live providers', String(pl.filter((p: any) => p.state === 'ready').length)]] }),
          ];
        setPlanets(graphPlanets({
          providers: pl,
          agents: reg.filter((x: any) => x.kind === 'agent'),
          skills,
          servers,
          plugins,
          projects: listProjects(),
          driveConnected: !!ds?.connected,
          driveFiles: Array.isArray((ds as any)?.files) ? (ds as any).files : [],
          devices: devs,
          memory: cm,
          waiting: { drive: pendDrive, device: pendDev, project: pendProj, memory: corePend, pr: ghPend },
        }));
          sys = items.map((it, i) => ({ ...it, r: 1.24, speed: 0.00005, phase: (i / items.length) * Math.PI * 2 + 0.3 }));
        }
        if (bigRef.current) {
          runsRef.current = rnRuns; prsRef.current = ghProps; setRunList(rnRuns.filter((x: any) => (x.steps ?? []).length).slice(0, 15));
          const lr = pickRun(rnRuns);
          liveRef.current = lr ? storyFromRun(lr as any, ghProps as any) : null;
          setLiveVer((v) => v + 1);
        }
        // Every run is its own node: nothing running is hidden in a counter.
        const rns: Node[] = bigRef.current ? rnRuns.slice(0, 11).map((x: any, i: number) => ({
          id: 'run:' + x.id, name: String(x.goal).replace(/^\[routine: [^\]]*\]\s*/, '').slice(0, 14), kind: 'run' as const, raw: x,
          tone: (x.status === 'running' || x.status === 'done' ? 'live' : 'draft') as Tone,
          r: 1.12, speed: 0.00006, phase: (i / Math.max(1, Math.min(rnRuns.length, 11) + 4)) * Math.PI * 2 + 1.1,
        })) : [];
        nodes.current = [...provs, ...ags, ...tks, ...rns, ...sys, ...buildTraceNodes(tracesRef.current, selTraceRef.current), ...actNodes.current, ...stageNodes.current];
        setList(nodes.current);
        setTasks(t.tasks ?? []);
        setStatus(`${provs.length} providers . ${ags.length} agents`);
      } catch {
        setStatus('link unavailable');
      }
    };
    reloadRef.current = load;
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => clearInterval(timer);
  }, []);

  // One graph per paint. The orbit's six-level drill walks this exact graph, so a node on the ring and the
  // same node in the drill can never disagree.
  const cosmosRef = useRef<Cosmos | null>(null);
  const graphPlanets = (facts: CosmosFacts) => {
    const g = buildCosmos(facts);
    cosmosRef.current = g;
    return planetsFromGraph(g);
  };

  // The planets read the same live endpoints the tabs use, on their own, so the view holds real numbers in every
  // cosmos layout (the node view only builds its data in the big layout).
  useEffect(() => {
    if (!planetView) return;
    let live = true;
    const loadPlanets = async () => {
      const J = async (u: string, init?: RequestInit) => fetch(u, { headers: authHeaders(), ...init }).then((r) => r.json()).catch(() => null);
      const post = (action: string) => J('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action }) });
      // Each source paints the moment it lands. /api/network takes about ten seconds (it runs the vault
      // rotation and the usage scans), and waiting for it held all eight bodies on zero.
      const facts: { [k: string]: any } = { loaded: { projects: true } as Record<string, boolean> };
      const paint = () => {
        // Read the registry at paint time: it is seeded a moment after boot, and a captured copy
        // would paint an empty tool count as if it were the truth.
        const reg = listRegistry();
        const devs = ((facts.dv?.devices ?? []) as any[]).filter((d: any) => !d.revoked);
        setPlanets(graphPlanets({
          providers: facts.n?.providers ?? [],
          agents: (facts.t?.agents ?? []) as any[],
          skills: reg.filter((x) => x.kind === 'skill'),
          servers: (facts.mc?.servers ?? []) as any[],
          plugins: reg.filter((x) => x.kind === 'plugin'),
          projects: listProjects(),
          driveConnected: !!facts.ds?.connected,
          driveFiles: Array.isArray((facts.ds as any)?.files) ? (facts.ds as any).files : [],
          devices: devs,
          memory: facts.cm ?? null,
          waiting: {
            drive: ((Array.isArray(facts.da) ? facts.da : (facts.da as any)?.actions ?? []) as any[]).filter((x) => x.status === 'pending_approval').length,
            device: ((facts.dv?.commands ?? []) as any[]).filter((x) => x.status === 'pending_approval' || x.status === 'pending').length,
            project: listProposals().length + listProjects().filter((x) => x.planDraft && x.planDraft.steps.length > 0).length,
            memory: ((facts.cm?.proposals ?? []) as any[]).length,
            pr: ((facts.gh?.proposals ?? []) as any[]).filter((x) => x.status === 'pending_approval').length,
          },
          loaded: { ...facts.loaded, tools: facts.loaded.tools === true && reg.length > 0 },
        }));
      };
      paint();
      const land = (id: string, pr: Promise<any>, put: (j: any) => void) => {
        void pr.then((j) => { if (!live || !j) return; put(j); facts.loaded[id] = true; paint(); }).catch(() => { /* that body keeps saying reading */ });
      };
      // The light overview carries the same provider states the body shows, in about a second.
      land('providers', J('/api/network?light=1'), (j) => { facts.n = j; });
      land('agents', J('/api/tasks'), (j) => { facts.t = j; });
      land('files', J('/api/companion?drivestatus=1'), (j) => { facts.ds = j; });
      land('devices', J('/api/companion'), (j) => { facts.dv = j; });
      land('tools', post('mcp_list'), (j) => { facts.mc = j; });
      land('memory', post('core_list'), (j) => { facts.cm = j; });
      land('governance', post('gh_list'), (j) => { facts.gh = j; });
      land('governance', J('/api/companion?driveactions=1'), (j) => { facts.da = j; });
    };
    void loadPlanets();
    const timer = setInterval(() => void loadPlanets(), 15000);
    return () => { live = false; clearInterval(timer); };
  }, [planetView]);
  // While a prompt is in flight, refresh the server trace every 3s so the chain grows live.
  // H: map a heard phrase to a camera/view action. Returns what it did, or null.
  const voiceCommand = (raw: string): string | null => {
    const t = raw.toLowerCase();
    const sectorFor = (r: number, label: string): string => { sectorRef.current = r; select(null); return label; };
    // Multilingual keyword map: Arabic (Egyptian + MSA), English, French, Spanish, German, Italian, Portuguese, Turkish, Russian, Hindi.
    if (/وكيل|وكالء|وكلاء|agent|agente|agenten|агент|एजेंट/.test(t)) return sectorFor(0.72, 'agents');
    if (/مزود|مزودين|provider|fournisseur|proveedor|anbieter|fornitore|sağlayıcı|провайдер|प्रदाता/.test(t)) return sectorFor(0.46, 'providers');
    if (/شغل|مهام|مهمة|تاسك|run|job|task|tâche|tarea|aufgabe|lavoro|iş|работ|कार्य/.test(t)) return sectorFor(1.0, 'jobs');
    if (/نظام|سيستم|system|système|sistema|sistem|систем|सिस्टम/.test(t)) return sectorFor(1.24, 'system');
    if (/مشاكل|مشكلة|خطأ|غلط|عطل|problem|issue|error|fail|problème|panne|fehler|problema|sorun|ошибк|समस्या/.test(t)) {
      const worst = list.filter((n) => n.kind === 'provider').sort((a2, b2) => ((b2.raw as any)?.health?.fail24h ?? 0) - ((a2.raw as any)?.health?.fail24h ?? 0))[0];
      select(worst && ((worst.raw as any)?.health?.fail24h ?? 0) > 0 ? worst.id : 'sys:health');
      return 'problems';
    }
    if (/رجع|ارجع|كله|ريست|reset|whole|full|back|retour|volver|zurück|indietro|geri|весь|назад|वापस/.test(t)) { sectorRef.current = null; viewRef.current.ry = 0; viewRef.current.rx = 0; select(null); return 'reset'; }
    if (/كبر|زوم ان|zoom in|agrandir|acercar|vergrößern|ingrandisci|yakınlaştır|приблиз|बड़ा/.test(t)) { zoomBy(1.25); return 'zoom in'; }
    if (/صغر|زوم اوت|zoom out|réduire|alejar|verkleinern|rimpicciolisci|uzaklaştır|отдал|छोटा/.test(t)) { zoomBy(1 / 1.25); return 'zoom out'; }
    return null;
  };
  const toggleVoice = (): void => {
    if (voiceRecRef.current) { try { voiceRecRef.current.onend = null; voiceRecRef.current.stop(); } catch { /* ignore */ } voiceRecRef.current = null; setVoiceOn(false); return; }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setVoiceHeard('speech recognition not supported in this browser'); return; }
    const rec = new Ctor();
    rec.continuous = true; rec.interimResults = false;
    rec.lang = voiceLang === 'auto' ? (navigator.language || 'ar-EG') : voiceLang;
    rec.onresult = (ev: any) => {
      const txt = String(ev.results[ev.results.length - 1][0].transcript ?? '');
      const did = voiceCommand(txt);
      setVoiceHeard(did ? `"${txt}" -> ${did}` : `"${txt}" -> no cosmos command`);
    };
    rec.onend = () => { if (voiceRecRef.current === rec) { try { rec.start(); } catch { /* ignore */ } } };
    try { rec.start(); voiceRecRef.current = rec; setVoiceOn(true); setVoiceHeard('listening…'); } catch { setVoiceHeard('mic start failed'); }
  };
  if (typeof window !== 'undefined' && /[?&]cosmosdebug=1/.test(window.location.search)) (window as any).__cosmosVoice = voiceCommand;

  // E: picking a trace in the scrubber re-renders the trace ring for that trace.
  useEffect(() => {
    selTraceRef.current = selTrace;
    nodes.current = [...nodes.current.filter((n) => n.kind !== 'trace'), ...buildTraceNodes(tracesRef.current, selTrace)];
    setList(nodes.current);
  }, [selTrace]);

  useEffect(() => {
    if (!act.thinking || !bigRef.current) return;
    const tickTrace = async () => {
      try {
        const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'trace_list' }) });
        const j = await r.json();
        tracesRef.current = j?.traces ?? [];
        setTraces(tracesRef.current);
        nodes.current = [...nodes.current.filter((n) => n.kind !== 'trace'), ...buildTraceNodes(tracesRef.current, selTraceRef.current)];
        setList(nodes.current);
      } catch { /* trace poll is best-effort */ }
    };
    void tickTrace();
    const t = setInterval(() => void tickTrace(), 3000);
    return () => clearInterval(t);
  }, [act.thinking]);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    // Off-screen copy of the central arc reactor, drawn by the same renderer and scaled down here.
    const arc = document.createElement('canvas');
    arc.style.cssText = 'position:fixed;left:-9999px;top:0;width:240px;height:240px;pointer-events:none';
    document.body.appendChild(arc);
    arcRef.current = arc;
    const stop = addRenderer((now) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
      const g = c.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      if (w < 40 || h < 40) return; // not laid out yet (or collapsed): nothing sensible to draw, and negative radii throw
      // On a narrow screen the story bar sits on top and the info cards on the bottom: keep the cosmos in the free band between them.
      const nar = bigRef.current && w < 700;
      const bandTop = nar ? 218 : 0, bandBot = nar ? h * 0.62 : h;
      const cx = w / 2, cy = nar ? (bandTop + bandBot) / 2 : h / 2, R = Math.max(8, nar ? Math.min(w, bandBot - bandTop) / 2 - 14 : Math.min(w, h) / 2 - 18);
      const isFull = fullRef.current;
      const RX = isFull ? Math.min(w * 0.3, R * 1.6) : R * 1.15, RY = isFull ? R * 0.72 : R * 0.78;
      const rgb = themeRgb();
      const tc = `${rgb[0]},${rgb[1]},${rgb[2]}`;
      if (isFull) {
        const m = mouse.current;
        m.sx += (m.x - m.sx) * 0.05; m.sy += (m.y - m.sy) * 0.05;
        g.globalAlpha = 1;
      }
      const sty = storyRef.current;
      const stTone = (i: number): Tone => { const x = sty?.stages[i]?.status; return x === 'done' ? 'live' : x === 'active' ? 'mock' : x === 'waiting' ? 'wait' : x === 'skipped' ? 'draft' : 'off'; };
      const tOf = (n: Node): Tone => (n.kind === 'stage' ? stTone(n.raw.idx) : n.tone);
      const fillOf = (n: Node): string => {
        if (n.kind === 'provider') return provColor(n.raw.id ?? n.name);
        if (n.kind === 'agent') return KIND.agent;
        if (n.id === 'sys:skills') return KIND.skill;
        if (n.id === 'sys:plugins') return KIND.mcp;
        return COLORS[tOf(n)];
      };
      const waitNow = !!sty?.waiting, doneNow = !!sty?.done;
      const vw = viewRef.current;
      if (now - vw.lastInteract > 30000) vw.ry += 0.00035;
      // Every node sits on a 3D shell (orbit angle + per-kind elevation), the whole cloud rotates with the view.
      const elevOf = (n: Node): number => {
        const h = (n.id.charCodeAt(1) || 3) + (n.id.charCodeAt(n.id.length - 1) || 7);
        const jitter = ((h % 7) - 3) * 0.045;
        const base = n.kind === 'provider' ? 0.14 : n.kind === 'agent' ? 0.3 : n.kind === 'task' ? 0.42 : n.kind === 'run' ? 0.38 : n.kind === 'trace' ? 0.18 : n.kind === 'stage' ? 0.26 : 0.32;
        return (h % 2 ? 1 : -1) * base + jitter;
      };
      const cosY = Math.cos(vw.ry), sinY = Math.sin(vw.ry), cosX = Math.cos(vw.rx), sinX = Math.sin(vw.rx);
      const pos = nodes.current.map((n) => {
        const a = n.phase + now * n.speed;
        const el = elevOf(n);
        const ox = Math.cos(a) * n.r, oy = Math.sin(el) * n.r, oz = Math.sin(a) * n.r;
        const wx = ox * cosY - oz * sinY;
        let wz = ox * sinY + oz * cosY;
        const wy = oy * cosX - wz * sinX;
        wz = oy * sinX + wz * cosX;
        return { n, x: cx + wx * RX, y: cy + (wz * 0.85 + wy * 0.35) * RY, depth: wy };
      });
      // camera: ease toward the selected node (or back to full view)
      const target = selRef.current ? pos.find((p) => p.n.id === selRef.current) : null;
      const cm = cam.current;
      const sector = bigRef.current ? sectorRef.current : null;
      const tz = target && !(w < 700 && selRef.current?.startsWith('stage:')) ? (selRef.current?.startsWith('stage:') ? 1.5 : fullRef.current ? 2.8 : 2.3) : sector ? Math.min(3, 1.35 / sector) : 1;
      const tx = target ? target.x : cx, ty = target ? target.y : cy;
      cm.z += (tz - cm.z) * (fullRef.current ? 0.07 : 0.12);
      cm.fx += (tx - (cm.fx || cx)) * (fullRef.current ? 0.07 : 0.12) + (cm.fx ? 0 : cx - cm.fx);
      cm.fy += (ty - (cm.fy || cy)) * (fullRef.current ? 0.07 : 0.12) + (cm.fy ? 0 : cy - cm.fy);
      const P = (x: number, y: number) => ({ x: cx + (x - cm.fx) * cm.z * uzRef.current, y: cy + (y - cm.fy) * cm.z * uzRef.current });
      g.lineWidth = 1;
      const ringSpecs: Array<{ k: number; label?: string }> = bigRef.current ? [{ k: 0.46 }, { k: 0.72 }, { k: 1.0 }, { k: 1.24 }] : [{ k: 0.52 }, { k: 0.84 }];
      labelHitRef.current = [];
      for (const { k: rk, label } of ringSpecs) {
        g.strokeStyle = isFull ? `rgba(${tc},0.22)` : 'rgba(167,139,250,0.16)';
        const o = P(cx, cy);
        if (isFull) g.setLineDash([2, 7]);
        g.beginPath(); g.ellipse(o.x, o.y, RX * rk * cm.z * uzRef.current, RY * rk * cm.z * uzRef.current, 0, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        if (label) {
          const lx = o.x - RX * rk * cm.z * uzRef.current, ly = o.y;
          const on = sectorRef.current === rk;
          g.font = 'bold 9px monospace'; g.textAlign = 'left';
          const tw = g.measureText(label).width;
          g.fillStyle = on ? 'rgba(157,107,255,0.35)' : 'rgba(20,14,40,0.55)';
          g.fillRect(lx - 5, ly - 9, tw + 10, 16);
          g.fillStyle = on ? '#e7e2ff' : 'rgba(200,190,255,0.6)';
          g.fillText(label, lx, ly + 3);
          g.font = isFull ? '11px monospace' : '9px monospace';
          labelHitRef.current.push({ x: lx - 6, y: ly - 10, w: tw + 12, h: 18, r: rk });
        }
      }
      // Health halo: outer ring colored by the real smoke-test status (green/amber/red; dim until the first smoke run).
      // The health halo is a wide ring: with the planets on it would cross their bodies, so the planets view shows
      // health on the GOVERNANCE body instead and the halo stays with the node view.
      if (bigRef.current && !planetView) {
        const hs = healthRef.current;
        const haloCol = !hs ? '139,134,168' : hs.overall === 'green' ? '52,211,153' : hs.overall === 'red' ? '248,113,113' : '245,197,66';
        const o2 = P(cx, cy);
        g.strokeStyle = `rgba(${haloCol},${(hs ? 0.45 : 0.2) + 0.15 * Math.sin(now / 900)})`;
        g.lineWidth = 2.5; g.shadowColor = `rgba(${haloCol},0.8)`; g.shadowBlur = hs ? 14 : 0;
        g.beginPath(); g.ellipse(o2.x, o2.y, RX * 1.42 * cm.z * uzRef.current, RY * 1.42 * cm.z * uzRef.current, 0, 0, Math.PI * 2); g.stroke();
        g.shadowBlur = 0; g.lineWidth = 1;
        g.font = 'bold 9px monospace'; g.textAlign = 'center'; g.fillStyle = `rgba(${haloCol},0.9)`;
        g.fillText(`HEALTH: ${hs ? hs.overall.toUpperCase() : 'NOT RUN YET'}`, o2.x, o2.y - RY * 1.42 * cm.z * uzRef.current - 6);
        g.textAlign = 'start'; g.font = isFull ? '11px monospace' : '9px monospace';
      }
      for (let i = 0; i < (isFull ? 0 : 26); i++) {
        const a = i * 2.4 + now / 9000, d = ((i * 37) % 100) / 100;
        g.fillStyle = `rgba(200,190,255,${0.15 + 0.2 * Math.sin(now / 700 + i)})`;
        g.fillRect(cx + Math.cos(a) * R * (0.25 + d) * 1.1, cy + Math.sin(a) * R * (0.25 + d) * 0.75, 1.4, 1.4);
      }
      const core = P(cx, cy);
      const sp: Array<{ id: string; x: number; y: number }> = [{ id: 'core', x: core.x, y: core.y }];
      pos.forEach(({ n, x, y }, i) => {
        const s = P(x, y);
        sp.push({ id: n.id, x: s.x, y: s.y, ap: Number(n.raw?.approvals?.count ?? 0) } as { id: string; x: number; y: number });
        if (n.kind === 'stage') return;
        if (n.tone === 'off') return;
        g.strokeStyle = `${fillOf(n)}33`;
        g.beginPath(); g.moveTo(core.x, core.y); g.lineTo(s.x, s.y); g.stroke();
        const f = waitNow ? ((i * 0.23) % 1) : busy.current && !doneNow ? ((now / 900 + i * 0.23) % 1) : ((now / (doneNow ? 5200 : 2600) + i * 0.37) % 1);
        g.fillStyle = fillOf(n);
        g.globalAlpha = waitNow ? 0.35 : 1;
        g.beginPath(); g.arc(core.x + (s.x - core.x) * f, core.y + (s.y - core.y) * f, busy.current ? 2.6 : 1.6, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      });
      if (sty) {
        const sp2 = pos.filter((p) => p.n.kind === 'stage').map((p) => P(p.x, p.y));
        for (let i = 0; i < sp2.length - 1; i++) {
          const done = sty.stages[i].status === 'done';
          g.strokeStyle = done ? `${COLORS.live}aa` : 'rgba(150,150,180,0.35)'; g.lineWidth = done ? 2 : 1; g.setLineDash(done ? [] : [3, 5]);
          g.beginPath(); g.moveTo(sp2[i].x, sp2[i].y); g.lineTo(sp2[i + 1].x, sp2[i + 1].y); g.stroke();
          if (done && sty.stages[i + 1].status === 'active' && !waitNow) { const q = (now / 700) % 1; g.fillStyle = COLORS.mock; g.beginPath(); g.arc(sp2[i].x + (sp2[i + 1].x - sp2[i].x) * q, sp2[i].y + (sp2[i + 1].y - sp2[i].y) * q, 3, 0, Math.PI * 2); g.fill(); }
        }
        {
          const k = `${sty.source}|${sty.scenario}|${sty.goal}`, ef = endFlash.current;
          if (ef.key === k && !sty.replay) {
            if (sty.done && !ef.done) { ef.kind = 'ok'; ef.at = now; }
            else if (sty.halted && !ef.halted) { ef.kind = 'bad'; ef.at = now; }
          }
          ef.key = k; ef.done = !!sty.done; ef.halted = !!sty.halted;
          const closed = sty.done && sp2.length > 2;
          const age = now - ef.at, flashing = ef.kind && age < 1600;
          const col = ef.kind === 'bad' ? '#ff4d4d' : COLORS.live;
          if (closed || (sty.halted && sp2.length > 2)) {
            // the circle closes: last stage joins the first
            g.strokeStyle = sty.halted ? '#ff4d4daa' : `${COLORS.live}aa`; g.lineWidth = 2; g.setLineDash([]);
            g.beginPath(); g.moveTo(sp2[sp2.length - 1].x, sp2[sp2.length - 1].y); g.lineTo(sp2[0].x, sp2[0].y); g.stroke();
          }
          if (flashing) {
            const pulse = 0.5 + 0.5 * Math.sin(age / 90);
            g.save(); g.shadowColor = col; g.shadowBlur = 18 + 14 * pulse; g.strokeStyle = col; g.globalAlpha = (1 - age / 1600) * (0.6 + 0.4 * pulse); g.lineWidth = 4;
            g.beginPath(); sp2.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath(); g.stroke();
            g.restore();
          }
        }
        g.setLineDash([]); g.lineWidth = 1;
        const at = (id: string) => sp.find((q) => q.id === id);
        const nowU = sty.stages[sty.active]?.uses;
        const agN = nodes.current.find((n) => n.kind === 'agent' && n.name === sty.agent);
        const pv = (nowU?.provider || sty.provider || '').toLowerCase();
        const pvN = pv ? nodes.current.find((n) => n.kind === 'provider' && (String(n.raw.id).toLowerCase() === pv || n.name.toLowerCase().includes(pv))) : undefined;
        const working = !waitNow && !doneNow && !sty.halted;
        const a1 = agN ? at(agN.id) : undefined, p1 = pvN ? at(pvN.id) : undefined;
        if (a1 && p1 && working) {
          const gr = g.createLinearGradient(a1.x, a1.y, p1.x, p1.y);
          gr.addColorStop(0, KIND.agent); gr.addColorStop(1, provColor(pvN!.raw.id ?? pvN!.name));
          g.strokeStyle = gr; g.lineWidth = 3; g.shadowColor = KIND.agent; g.shadowBlur = 12;
          g.beginPath(); g.moveTo(a1.x, a1.y); g.lineTo(p1.x, p1.y); g.stroke(); g.shadowBlur = 0; g.lineWidth = 1;
          for (let d = 0; d < 3; d++) { const q = ((now / 900) + d / 3) % 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(a1.x + (p1.x - a1.x) * q, a1.y + (p1.y - a1.y) * q, 3, 0, Math.PI * 2); g.fill(); }
          g.font = '11px monospace'; g.fillStyle = '#fff'; g.textAlign = 'center';
          g.fillText(`${sty.agent} > ${pvN!.name}`, (a1.x + p1.x) / 2, (a1.y + p1.y) / 2 - 8);
          g.textAlign = 'start';
        }
        const RES_MEM = '#38bdf8';
        const resFor = (u: Story['stages'][number]['uses'] | undefined): Array<[string, string]> => {
          if (!u) return [];
          const out: Array<[string, string]> = [];
          if (u.skills.length) out.push(['sys:skills', KIND.skill]);
          if (u.plugins.length) out.push(['sys:plugins', KIND.mcp]);
          if (u.tools.includes('memory')) out.push(['sys:core', RES_MEM]);
          if (u.tools.some((t) => /web search|web fetch/.test(t))) out.push(['sys:web', RES_MEM]);
          if (u.tools.some((t) => /gh_propose|GitHub pull request/i.test(t))) out.push(['sys:github', '#c084fc']);
          return out;
        };
        // Every stage links to the resources it actually used (memory, web, GitHub, skills, plugins); the active stage's links are brighter and flow.
        sty.stages.forEach((s, i) => {
          const sn = at('stage:' + i);
          if (!sn || s.status === 'todo' || s.status === 'skipped') return;
          for (const [id, col] of resFor(s.uses)) {
            const t = at(id);
            if (!t) continue;
            const hot = i === sty.active && working;
            g.globalAlpha = hot ? 1 : 0.35;
            g.strokeStyle = col;
            g.lineWidth = hot ? 2 : 1.2;
            g.setLineDash([5, 4]);
            g.lineDashOffset = -((now / 60) % 9);
            g.beginPath(); g.moveTo(sn.x, sn.y); g.lineTo(t.x, t.y); g.stroke();
            g.setLineDash([]);
            g.globalAlpha = 1;
            g.lineWidth = 1;
          }
        });
        const memUsedAny = sty.stages.some((s) => s.uses.tools.includes('memory'));
        (sty as any).__hl = { agent: agN?.id && working ? agN.id : '', prov: pvN?.id && working ? pvN.id : '', skills: nowU?.skills.length ? 'sys:skills' : '', mcp: nowU?.plugins.length ? 'sys:plugins' : '', mem: memUsedAny && working ? 'sys:core' : '' };
      }
      // Every running run links to its agent, not only the one the story follows.
      const atN = (id: string) => sp.find((q) => q.id === id);
      for (const rn of nodes.current.filter((n) => n.kind === 'run' && n.raw?.status === 'running')) {
        const agN2 = nodes.current.find((n) => n.kind === 'agent' && n.name === rn.raw.agent);
        const ra = atN(rn.id), rb = agN2 ? atN(agN2.id) : undefined;
        if (ra && rb) {
          g.strokeStyle = KIND.agent; g.globalAlpha = 0.35; g.setLineDash([4, 4]);
          g.beginPath(); g.moveTo(ra.x, ra.y); g.lineTo(rb.x, rb.y); g.stroke();
          g.setLineDash([]); g.globalAlpha = 1;
        }
      }
      // The server trace chain: each recorded event links to the next, and intake links to the brain node.
      const trN = sp.filter((q) => q.id.startsWith('trace:'));
      if (trN.length) {
        const brainN = atN('sys:brain');
        const link = (a: { x: number; y: number }, b: { x: number; y: number }, col: string, alpha: number) => {
          g.strokeStyle = col; g.globalAlpha = alpha; g.setLineDash([3, 3]); g.lineDashOffset = -((now / 80) % 6);
          g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
          g.setLineDash([]); g.globalAlpha = 1;
        };
        for (let i = 1; i < trN.length; i++) link(trN[i - 1], trN[i], '#e7e2ff', 0.4);
        if (brainN && trN[0]) link(trN[0], brainN, '#b79aff', 0.5);
      }
      screen.current = sp;
      if (typeof window !== 'undefined' && /[?&]cosmosdebug=1/.test(window.location.search)) { (window as any).__cosmosNodes = sp; (window as any).__cosmosLabels = labelHitRef.current; (window as any).__cosmosSector = sectorRef.current; (window as any).__cosmosCam = { z: cam.current.z };
      if (/[?&]cosmosdebug=1/.test(window.location.search)) (window as any).__cosmosDbl = ((window as any).__cosmosDbl || 0); }
      const arc = arcRef.current;
      if (arc) {
        renderArcCore(arc, now);
        const sz = (isFull ? 260 : bigRef.current ? 190 : 120) * Math.min(cm.z, 1.5);
        g.drawImage(arc, core.x - sz / 2, core.y - sz / 2, sz, sz);
      }
      g.font = isFull ? '11px monospace' : '9px monospace';
      const pList = (planets.length ? planets : planetsFromGraph(buildCosmos({ loaded: {} }))).filter((p) => !hiddenPlanets.includes(p.id));
      planetBoxesRef.current = pList.map((_, i) => { const sl = orbitSlot(i, pList.length, orbitPhase); return { x: (sl.x / 100) * w, y: (sl.y / 100) * h }; });
      const drawOrder = pos.map((_, i) => i).sort((a2, b2) => (pos[a2].depth ?? 0) - (pos[b2].depth ?? 0));
      // Dense clusters stay readable: a label that would land on one already drawn is skipped, and the node keeps its
      // mark and its tooltip. The selected node always keeps its label, so nothing you picked goes unnamed.
      const drawnLabels: Array<{ x: number; y: number; w: number }> = [];
      drawOrder.forEach((i) => {
        const n = pos[i].n;
        const s = sp[i + 1];
        const depth = Math.max(-1.2, Math.min(1.2, pos[i].depth ?? 0));
        const depthScale = 1 + depth * 0.22;
        g.globalAlpha = 0.5 + 0.5 * ((depth + 1.2) / 2.4);
        const isSel = selRef.current === n.id;
        const tn = tOf(n);
        const col = fillOf(n);
        const hl: any = (sty as any)?.__hl;
        const lit = !!hl && (hl.agent === n.id || hl.prov === n.id || hl.skills === n.id || hl.mcp === n.id || hl.mem === n.id);
        const pulse = tn === 'wait' ? 1 + 0.25 * Math.sin(now / 260) : 1;
        const k = (isSel ? 1.8 : Math.min(cm.z, 1.3)) * pulse * depthScale;
        g.shadowColor = col; g.shadowBlur = tn === 'off' ? 0 : tn === 'wait' ? 30 : isSel ? 22 : 10;
        g.fillStyle = col;
        g.beginPath();
        if (n.kind === 'provider') g.arc(s.x, s.y, 5 * k, 0, Math.PI * 2);
        else if (n.kind === 'stage') g.arc(s.x, s.y, 7 * k, 0, Math.PI * 2);
        else if (n.kind === 'task') g.rect(s.x - 5 * k, s.y - 4 * k, 10 * k, 8 * k);
        else if (n.kind === 'activity') g.arc(s.x, s.y, 3 * k, 0, Math.PI * 2);
        else if (n.kind === 'system') g.roundRect(s.x - 6 * k, s.y - 6 * k, 12 * k, 12 * k, 3 * k);
        else if (n.kind === 'trace') g.arc(s.x, s.y, 3.5 * k, 0, Math.PI * 2);
        else { g.moveTo(s.x, s.y - 6 * k); g.lineTo(s.x + 6 * k, s.y); g.lineTo(s.x, s.y + 6 * k); g.lineTo(s.x - 6 * k, s.y); g.closePath(); }
        g.fill();
        g.shadowBlur = 0;
        if (n.kind === 'provider' || n.kind === 'agent' || n.kind === 'system') {
          // F: provider ring color follows its real 24h record (green all-ok, amber some fails, red mostly fails, provider color when no data).
          let ringCol = col;
          if (n.kind === 'provider') {
            const ok = (n.raw as any)?.health?.ok24h ?? 0, fl = (n.raw as any)?.health?.fail24h ?? 0;
            if (ok + fl > 0) ringCol = fl / (ok + fl) > 0.5 ? '#f87171' : fl > 0 ? '#f5c542' : '#34d399';
          }
          g.strokeStyle = ringCol; g.lineWidth = lit ? 2.5 : 1.2; g.setLineDash(tn === 'mock' || tn === 'draft' ? [2, 3] : []);
          g.beginPath(); g.arc(s.x, s.y, (lit ? 12 + 2 * Math.sin(now / 200) : 9) * k, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
        }
        // D: a notice from the last minute pulses the node it concerns (accent color).
        const pulseUntil = noticePulseRef.current.get(n.id) ?? 0;
        if (now < pulseUntil) {
          const pr = (now / 550) % 1;
          g.globalAlpha = 0.8 * (1 - pr);
          g.strokeStyle = '#b79aff'; g.lineWidth = 2.2;
          g.beginPath(); g.arc(s.x, s.y, (11 + 15 * pr) * k, 0, Math.PI * 2); g.stroke();
          g.globalAlpha = 1; g.lineWidth = 1;
        }
        // Live pulse: expanding ring on agents with a live task and on running runs (real status from load).
        const workingNode = (n.kind === 'agent' && liveAgentsRef.current.has(String((n.raw as any)?.name ?? ''))) || (n.kind === 'run' && liveRunsRef.current.has(String((n.raw as any)?.id ?? '')));
        if (workingNode) {
          const pr = (now / 700) % 1;
          g.globalAlpha = 0.75 * (1 - pr);
          g.strokeStyle = col; g.lineWidth = 2;
          g.beginPath(); g.arc(s.x, s.y, (10 + 16 * pr) * k, 0, Math.PI * 2); g.stroke();
          g.globalAlpha = 1; g.lineWidth = 1;
        }
        g.fillStyle = tn === 'wait' ? COLORS.wait : tn === 'off' || tn === 'draft' ? '#8b86a8' : '#e7e2ff';
        if (n.kind !== 'trace' || isSel) {
          // A short form, never a cut word: the full name stays in the tooltip and in the panel.
          const shortName = (v: string): string => {
            if (v.length <= 14) return v;
            const words = v.split(/\s+/).filter(Boolean);
            let out = '';
            for (const w of words) { if ((out + ' ' + w).trim().length > 14) break; out = (out + ' ' + w).trim(); }
            return out || v.slice(0, 14);
          };
          const label = shortName(n.name) + (lit && n.kind === 'agent' ? ' . WORKING' : '');
          const tw = g.measureText(label).width;
          const ly = s.y + 16 * k;
          const nearCore = Math.hypot(s.x - cx, s.y - cy) < 108;
          const onPlanet = planetView && planetBoxesRef.current.some((b) => Math.abs(b.x - s.x) < 58 && Math.abs(b.y - s.y) < 84);
          const clash = !isSel && (nearCore || onPlanet || drawnLabels.some((b) => Math.abs(b.y - ly) < 11 && Math.abs(b.x - s.x) < (b.w + tw) / 2 + 4));
          if (!clash) { drawnLabels.push({ x: s.x, y: ly, w: tw }); g.fillText(label, s.x, ly); }
        }
        // F: small live stats line under providers (24h ok/fail + avg latency from real traces when it exists).
        if (n.kind === 'provider' && bigRef.current) {
          const ok = (n.raw as any)?.health?.ok24h ?? 0, fl = (n.raw as any)?.health?.fail24h ?? 0;
          const ms = provLatencyRef.current.get(n.id);
          g.fillStyle = '#8b86a8'; g.font = '8px monospace'; g.textAlign = 'center';
          g.fillText(`${ok}ok/${fl}fail 24h${ms !== undefined ? ` . ~${ms}ms` : ''}`, s.x, s.y + 26 * k);
          g.textAlign = 'start'; g.font = isFull ? '11px monospace' : '9px monospace';
        }
        // Interactive markers: amber pulsing dot = approvals waiting (with count); gray dot = needs connecting.
        const appr = (n.raw as any)?.approvals, conn = (n.raw as any)?.connect;
        if (appr?.count) {
          g.globalAlpha = 0.6 + 0.4 * Math.sin(now / 280);
          g.fillStyle = COLORS.wait; g.shadowColor = COLORS.wait; g.shadowBlur = 12;
          g.beginPath(); g.arc(s.x + 10 * k, s.y - 10 * k, 4.5 * k, 0, Math.PI * 2); g.fill();
          g.shadowBlur = 0; g.globalAlpha = 1;
          g.fillStyle = '#120a00'; g.font = `bold ${Math.max(8, 7 * k)}px monospace`; g.textAlign = 'center';
          g.fillText(String(appr.count), s.x + 10 * k, s.y - 10 * k + 2.6 * k);
          g.textAlign = 'start'; g.font = isFull ? '11px monospace' : '9px monospace';
        } else if (conn) {
          g.fillStyle = '#8b86a8'; g.globalAlpha = 0.9;
          g.beginPath(); g.arc(s.x + 10 * k, s.y - 10 * k, 3.5 * k, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 1;
        }
        g.globalAlpha = 1;
      });
    });
    return () => {
      stop();
      arc.remove();
      arcRef.current = null;
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
    viewRef.current.lastInteract = performance.now();
  };
  const onPointerMoveDrag = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    d.moved = true;
    viewRef.current.ry += dx * 0.006;
    viewRef.current.rx = Math.max(-1.1, Math.min(1.1, viewRef.current.rx + dy * 0.006));
    d.x = e.clientX; d.y = e.clientY;
    viewRef.current.lastInteract = performance.now();
  };
  const onPointerUp = (): void => {
    if (dragRef.current?.moved) suppressClickRef.current = Date.now();
    dragRef.current = null;
    viewRef.current.lastInteract = performance.now();
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (typeof window !== 'undefined' && /[?&]cosmosdebug=1/.test(window.location.search)) (window as any).__cosmosDbl = ((window as any).__cosmosDbl || 0) + 1;
    const hit = labelHitRef.current.find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
    sectorRef.current = hit ? (sectorRef.current === hit.r ? null : hit.r) : null;
    if (hit) select(null);
    viewRef.current.ry = 0; viewRef.current.rx = 0; viewRef.current.lastInteract = performance.now();
  };
  const SYS_PLACE: Record<string, string> = { drive: 'library/files', device: 'settings/companion', github: 'work/pr', core: 'library/memory', wiki: 'library/wiki', skills: 'library/helpers', plugins: 'library/tools', brain: 'settings/providers', health: 'settings/providers', runner: 'work', web: 'settings/companion', summary: 'settings/companion', knowledge: 'library/memory', approvals: 'library/files' };
  const placeOf = (id: string): string | null => {
    const nd = list.find((x) => x.id === id);
    if (!nd) return null;
    if (nd.kind === 'provider') return 'settings/providers';
    if (nd.kind === 'agent') return 'library/helpers';
    if (nd.kind === 'task' || nd.kind === 'run') return 'work';
    if (nd.kind === 'system') return SYS_PLACE[id.replace('sys:', '')] ?? null;
    return null;
  };
  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best: { id: string; d: number } | null = null;
    for (const p of screen.current) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < (p.id === 'core' ? 50 : 22) && (!best || d < best.d)) best = { id: p.id, d };
    }
    setCtxMenu(best ? { id: best.id, x, y } : null);
  };
  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setCtxMenu(null);
    if (Date.now() - suppressClickRef.current < 300) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    let best: { id: string; d: number } | null = null;
    for (const p of screen.current) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < (p.id === 'core' ? 50 : 22) && (!best || d < best.d)) best = { id: p.id, d };
    }
    select(best && best.id !== selRef.current ? best.id : null);
  };

  const node = list.find((n) => n.id === sel);
  const liveTasks = tasks.filter((t) => LIVE.includes(t.status));
  const work = (n?: Node) =>
    (n ? liveTasks.filter((t) => (n.kind === 'provider' ? t.provider === n.raw.id : t.agentName === n.raw.name)) : liveTasks);
  const rows: Array<[string, string]> = [];
  let title = 'J.A.R.V.I.S CORE';
  let tone: Tone = 'live';
  if (sel === 'core') {
    rows.push(['role', 'orchestrator. every call goes through the gateway'], ['providers', String(list.filter((n) => n.kind === 'provider').length)], ['agents', `${list.filter((n) => n.kind === 'agent' && n.tone === 'live').length} approved / ${list.filter((n) => n.kind === 'agent').length}`]);
  } else if (node?.kind === 'provider') {
    const p = node.raw;
    title = p.name; tone = node.tone;
    rows.push(['status', STATE_LABEL[p.state] ?? p.state], ['type', p.category], ['key', p.credential ? `...${p.credential.last4} (${p.credential.status})` : 'none'], ['last ok', ago(p.health?.lastOk)], ['24h', `${p.health?.ok24h ?? 0} ok / ${p.health?.fail24h ?? 0} fail`], ['limits', `$${p.policy.dailySpendLimitUsd ?? '?'}/day . $${p.policy.monthlySpendLimitUsd ?? '?'}/mo . max data: ${p.policy.maxSensitivityAllowed}`]);
    if (p.blockedReason) rows.push(['blocked', String(p.blockedReason)]);
    if (p.health?.lastError) rows.push(['last error', String(p.health.lastError.detail).slice(0, 90)]);
  } else if (node?.kind === 'agent') {
    const a = node.raw;
    title = a.name; tone = node.tone;
    rows.push(['status', a.status === 'approved' ? 'APPROVED' : 'DRAFT (not approved, cannot run)'], ['type', 'Markdown agent']);
    if (a.description) rows.push(['about', String(a.description).slice(0, 140)]);
  }
  if (node?.kind === 'system') {
    title = String(node.raw.title); tone = node.tone;
    rows.push(...(node.raw.rows as Array<[string, string]>));
  }
  if (node?.kind === 'run') {
    const x = node.raw;
    title = 'RUN'; tone = node.tone;
    rows.push(['goal', String(x.goal).slice(0, 120)], ['status', String(x.status).toUpperCase()], ['agent', String(x.agent ?? 'default')], ['steps', `${(x.steps ?? []).length}/${x.maxSteps ?? '?'}`], ['mode', String(x.mode ?? 'research')]);
    if (x.error) rows.push(['error', String(x.error).slice(0, 90)]);
  } else if (node?.kind === 'task') {
    const x = node.raw;
    title = 'TASK'; tone = node.tone;
    rows.push(['goal', String(x.goal).slice(0, 120)], ['status', `${String(x.status).toUpperCase()}${x.outcome ? ' . ' + String(x.outcome).toUpperCase() : ''}`], ['via', `${x.provider ?? 'groq'}${x.agentName ? ' . agent ' + x.agentName : ''}`], ['steps', String((x.steps ?? []).length)], ['budget', `$${(x.usedUsd ?? 0).toFixed(3)} of $${x.maxUsd ?? '?'}`]);
  } else if (node?.kind === 'stage') {
    const sg = story?.stages[node.raw.idx];
    title = `STORY . ${sg?.label ?? ''}`; tone = sg?.status === 'waiting' ? 'wait' : sg?.status === 'done' ? 'live' : sg?.status === 'active' ? 'mock' : 'off';
    rows.push(['status', `${String(sg?.status ?? '').toUpperCase()}${story?.replay ? ' . REPLAY' : ' . LIVE'}`], ['what', sg?.detail ?? ''], ['step', story ? `${story.step}/${story.maxSteps}` : ''], ['run', story ? `${story.scenario}: ${story.goal.slice(0, 80)}` : '']);
    if (sg?.status === 'waiting') rows.push(['gate', 'open AGENTS > PULL REQUESTS and APPROVE the hash. Nothing moves until you do.']);
  } else if (node?.kind === 'trace') {
    const x = node.raw;
    const evs = (x.trace?.events ?? []) as Array<Record<string, unknown>>;
    title = 'SERVER TRACE . REAL RECORD'; tone = node.tone;
    rows.push(['turn', String(x.trace?.id ?? '').slice(0, 24)], ['state', x.trace?.done ? `DONE . ${evs.length} events` : `IN FLIGHT . ${evs.length} events so far`], ['this event', `${String(x.event?.step ?? '')}${x.event?.ms !== undefined ? ` . ${x.event.ms}ms` : ''}`]);
    rows.push(['events', evs.map((e) => String(e.step)).join(' > ').slice(0, 180)]);
    rows.push(['rule', 'metadata only: step names, provider/model, status, sizes, timings. No prompt text, no reply text.']);
    const brainAudits = auditsRef.current.slice(0, 5);
    if (brainAudits.length) rows.push(['recent brain audits', brainAudits.map((a) => `${a.type} (${a.target})`).join(' . ').slice(0, 170)]);
  } else if (node?.kind === 'activity') {
    const x = node.raw;
    title = 'ACTIVITY'; tone = node.tone;
    rows.push(['step', String(x.label)], ['at', String(x.at)], ['detail', String(x.detail ?? '').slice(0, 140)]);
  }
  const doing = sel && node && (node.kind === 'provider' || node.kind === 'agent') ? work(node) : sel === 'core' ? work() : node?.kind === 'task' && LIVE.includes(node.raw.status) ? [node.raw] : [];

  const narrow = typeof window !== 'undefined' && window.innerWidth < 700;
  const storyBar = bigRef.current ? (
    <div className="cosmos-storybar flex flex-wrap items-center gap-2 font-mono-tech text-[10px]">
      {/* One bar: the directive line lives here, in the same row as the cosmos controls. */}
      {full && <CommandConsole compact />}
      <button type="button" onClick={() => { setStoryOn((v) => !v); setTick(0); }} className={`hud-btn px-2 py-0.5 tracking-widest ${storyOn ? 'active' : ''}`}>STORY MODE {storyOn ? 'ON' : 'OFF'}</button>
      {!full && <button type="button" title="JARVIS says what it is doing at each stage (browser voice, plus the line below)" onClick={() => setNarrate((v) => { try { localStorage.setItem('jarvis_narrate', v ? 'off' : 'on'); } catch { /* ignore */ } if (v) window.speechSynthesis?.cancel(); return !v; })} className={`hud-btn px-2 py-0.5 tracking-widest ${narrate ? 'active' : ''}`}>NARRATE {narrate ? 'ON' : 'OFF'}</button>}
      {!full && <ViewSwitch />}
      <button type="button" title="The cosmos as eight planets: providers, agents, tools, projects, files, devices, memory, governance. Each shows its real count; a waiting count sits on the planet, and clicking one gives its numbers and the same quick actions as the node menu." aria-pressed={planetView} onClick={() => setPlanetView((v) => !v)} className={`hud-btn px-2 py-0.5 tracking-widest ${planetView ? 'active' : ''}`}>PLANETS {planetView ? 'ON' : 'OFF'}</button>
      <button type="button" title="The conversation, as a large surface over the cosmos" aria-pressed={chatOpen} onClick={() => setChatOpen(true)} className="hud-btn px-2 py-0.5 tracking-widest">CHAT</button>
      {!full && <button type="button" title="Voice commands for the camera, in your language: ركز على الوكلاء / المزودين / الشغل / النظام . وريني المشاكل . رجع العقل كله . كبر / صغر" onClick={toggleVoice} className={`hud-btn px-2 py-0.5 tracking-widest ${voiceOn ? 'active' : ''}`}>VOICE {voiceOn ? 'ON' : 'OFF'}</button>}
      {!full && <button type="button" title="Listening language: AUTO follows your browser language. Click to force Arabic or English." onClick={() => { const next = voiceLang === 'auto' ? 'ar-EG' : voiceLang === 'ar-EG' ? 'en-US' : 'auto'; try { localStorage.setItem('jarvis_cosmos_voice_lang', next); } catch { /* ignore */ } setVoiceLang(next); if (voiceRecRef.current) { toggleVoice(); toggleVoice(); } }} className="hud-btn px-1.5 py-0.5 tracking-widest">{voiceLang === 'auto' ? 'AUTO LANG' : voiceLang === 'ar-EG' ? 'عربي' : 'EN'}</button>}
      {voiceHeard && <span className="text-[var(--text-dim)] max-w-[240px] truncate" title={voiceHeard}>{voiceHeard}</span>}
      {bigRef.current && traces.length > 0 && (
        <select
          className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-1 py-0.5 text-[var(--text-main)] max-w-[210px]"
          title="Real server-side records of the last 50 prompts (metadata only: steps, model, status, timings). Pick one to see its chain on the ring; back to LATEST returns to the newest."
          value={selTrace ?? ''}
          onChange={(e) => setSelTrace(e.target.value || null)}
        >
          <option value="">TRACE {traces[0].done ? 'DONE' : 'LIVE'} . {(traces[0].events ?? []).length} ev . latest</option>
          {traces.slice(0, 50).map((t: any) => {
            const hasErr = (t.events ?? []).some((e: any) => e.status === 'error');
            const mark = !t.done ? '...' : hasErr ? 'ERR' : 'ok';
            return <option key={t.id} value={t.id}>{mark} {new Date(t.updatedAt ?? 0).toLocaleTimeString('en-GB', { hour12: false })} . {(t.events ?? []).length} ev</option>;
          })}
        </select>
      )}
      {/* EXPAND lives in the header inside the field, not twice. */}
      {full && <span className="flex items-center gap-1">
      </span>}
      {storyOn && <select className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-1 py-0.5 text-[var(--text-main)] max-w-[230px]" value={scn} onChange={(e) => { setScn(e.target.value); setTick(0); setPaused(false); }}><option value="live">LIVE: latest run</option><optgroup label="REPLAY a real run">{runList.map((r: any) => <option key={r.id} value={'r:' + r.id}>REPLAY: {String(r.goal).replace(/^\[routine: [^\]]*\]\s*/, '').slice(0, 34)} ({r.status})</option>)}</optgroup></select>}
      {storyOn && !(scn === 'live' && liveNow()) && (() => { const n = framesFor().length; return !n ? null : <>
        <button type="button" className="hud-btn px-1.5 py-0.5" title="previous step" onClick={() => { setPaused(true); setTick((x) => Math.max(0, x - 1)); }}>◀</button>
        <button type="button" className="hud-btn px-2 py-0.5" onClick={() => setPaused((v) => !v)}>{paused ? 'PLAY' : 'PAUSE'}</button>
        <button type="button" className="hud-btn px-1.5 py-0.5" title="next step" onClick={() => { setPaused(true); setTick((x) => Math.min(n - 1, x + 1)); }}>▶</button>
        <input type="range" min={0} max={Math.max(0, n - 1)} value={Math.min(tick, n - 1)} onChange={(e) => { setPaused(true); setTick(Number(e.target.value)); }} className="w-28" aria-label="step" />
        <select className="bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded px-1 py-0.5 text-[var(--text-main)]" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{[0.5, 1, 2, 4].map((x) => <option key={x} value={x}>{x}x</option>)}</select>
      </>; })()}
      {storyOn && scn === 'live' && runList.filter((r: any) => r.status === 'running').length > 0 && (
        <div className="flex flex-nowrap items-center gap-x-3 gap-y-0.5 min-w-0" data-testid="runs-strip">
          {runList.filter((r: any) => r.status === 'running').map((r: any) => (
            <button key={r.id} type="button" title="focus this run in the story" onClick={() => setFocusRun(focusRun === r.id ? '' : r.id)} className="font-mono-tech text-[10px] text-left min-w-0">
              <span style={{ color: COLORS.live }}>{focusRun === r.id ? '▣' : '▢'} {String(r.agent ?? 'agent')}</span>
              <span className="text-[var(--text-dim)]"> {(r.steps ?? []).length}/{r.maxSteps} . {String(r.goal).replace(/^\[routine: [^\]]*\]\s*/, '').slice(0, 28)}</span>
            </button>
          ))}
        </div>
      )}
      {(storyOn && narrLine && story?.scenario === 'chat prompt') || story ? (
        <div className="flex flex-nowrap items-center gap-x-3 gap-y-1 min-w-0">
          {storyOn && narrLine && story?.scenario === 'chat prompt' && <span data-testid="narration" className="text-[var(--primary)] md:shrink-0">JARVIS: {narrLine}</span>}
          {story && <>
            <span className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[var(--text-main)]">STAGE {Math.min(story.active + 1, 6)}/6 {story.stages[story.active]?.label}</span>
              <span className="text-[var(--text-main)]">STEP {story.step}/{story.maxSteps}</span>
              <span style={{ color: COLORS.live }}>{story.replay ? 'REPLAY . real run' : 'LIVE'}</span>
              {story.waiting && <span style={{ color: COLORS.wait }} className="font-bold">WAITING FOR YOUR APPROVAL</span>}
              {story.done && <span style={{ color: COLORS.live }}>DONE</span>}
              {story.halted && <span className="text-[var(--alert)]">RUN STOPPED</span>}
              <span className="flex gap-1">{story.stages.map((x, i) => <span key={x.id} title={x.label} style={{ background: COLORS[x.status === 'done' ? 'live' : x.status === 'active' ? 'mock' : x.status === 'waiting' ? 'wait' : 'off'], opacity: x.status === 'skipped' ? 0.4 : 1 }} className="inline-block w-4 h-1.5 rounded">{i < 0 ? '' : ''}</span>)}</span>
            </span>
          </>}
        </div>
      ) : storyOn && !narrLine ? (
        <div className="flex flex-nowrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="text-[var(--text-dim)]">NO RUN YET . the stages play here live once JARVIS runs something real, and a finished run can be replayed</span>
        </div>
      ) : null}
    </div>
  ) : null;
  const nowU = story?.stages[story.active]?.uses;
  const memUsed = !!story && story.stages.some((s) => s.uses.tools.includes('memory'));
  const working = !!story && !story.waiting && !story.done && !story.halted;
  const chip = (t: string, c: string) => <span key={t} className="px-1.5 py-0.5 rounded border" style={{ borderColor: c, color: c }}>{t}</span>;
  const provList = list.filter((n) => n.kind === 'provider');
  // A legend is a table of marks, not a sentence: one item per cell, two columns, so a row can never run into
  // the next one and the left edge of every row lines up. The plate keeps the canvas labels behind it out of
  // the way, so nothing reads as doubled text.
  const legend = bigRef.current && storyOn ? (
    <div className="legend-plate">
      <span className="legend-title">LEGEND</span>
      <div className="legend-grid">
        <span style={{ color: KIND.agent }}>◆ AGENT</span>
        <span style={{ color: KIND.skill }}>▢ SKILLS</span>
        <span style={{ color: KIND.mcp }}>▢ PLUGINS/MCP</span>
        {provList.map((p) => <span key={p.id} title={p.name} style={{ color: provColor(p.raw.id ?? p.name) }}>● {p.name}</span>)}
        <span style={{ color: COLORS.live }}>● stage done</span>
        <span style={{ color: COLORS.mock }}>● stage active</span>
        <span style={{ color: COLORS.wait }}>● waiting approval</span>
        <span className="text-[var(--text-dim)]">solid ring = live</span>
        <span className="text-[var(--text-dim)]">dashed ring = pending</span>
      </div>
    </div>
  ) : null;
  const nowPanel = bigRef.current && storyOn && story ? (
    <div className={`${full ? 'glass-card ' : ''}bg-black/40 border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 font-mono-tech text-[11px] flex flex-col gap-1.5`}>
      <div className="flex items-center justify-between"><span className="font-orbitron text-[11px] tracking-widest text-[var(--primary)]">NOW . STAGE {story.active + 1} {story.stages[story.active]?.label}</span><span style={{ color: COLORS.live }}>{story.replay ? 'REPLAY' : 'LIVE'}</span></div>
      {!!story.goal && <div className="flex gap-2 items-start"><span className="text-[var(--text-dim)] w-16 shrink-0">goal</span><span className="text-[var(--text-main)] break-words">{story.goal.slice(0, 90)}</span></div>}
      <div className="flex gap-2 items-center"><span className="text-[var(--text-dim)] w-16 shrink-0">agent</span>{story.agent ? chip(story.agent, KIND.agent) : <span className="text-[var(--text-dim)]">none (default JARVIS)</span>}<span style={{ color: working ? COLORS.live : COLORS.wait }}>{working ? '● WORKING' : story.waiting ? '● WAITING FOR YOU' : story.done ? '● DONE' : '● IDLE'}</span></div>
      <div className="flex gap-2 items-center"><span className="text-[var(--text-dim)] w-16 shrink-0">runner</span>{story.scenario === 'chat prompt' ? <span className="text-[var(--text-dim)]">not a runner job . live chat reply</span> : chip(story.replay ? 'runner job . replay' : 'runner job', KIND.agent)}</div>
      <div className="flex gap-2 items-center"><span className="text-[var(--text-dim)] w-16 shrink-0">provider</span>{(nowU?.provider || (working && story.active < 4 ? story.provider : '')) ? chip(nowU?.provider || story.provider, provColor(nowU?.provider || (working && story.active < 4 ? story.provider : ''))) : <span className="text-[var(--text-dim)]">none at this stage</span>}</div>
      <div className="flex gap-2 items-start flex-wrap"><span className="text-[var(--text-dim)] w-16 shrink-0">skills</span>{nowU?.skills.length ? nowU.skills.map((x) => chip(x, KIND.skill)) : <span className="text-[var(--text-dim)]">none referenced by this agent</span>}</div>
      <div className="flex gap-2 items-start flex-wrap"><span className="text-[var(--text-dim)] w-16 shrink-0">tools</span>{nowU?.tools.length ? nowU.tools.map((x) => chip(x, '#e7e2ff')) : <span className="text-[var(--text-dim)]">none</span>}</div>
      <div className="flex gap-2 items-center"><span className="text-[var(--text-dim)] w-16 shrink-0">memory</span>{memUsed ? chip('core memory', '#38bdf8') : <span className="text-[var(--text-dim)]">none recalled</span>}</div>
      <div className="flex gap-2 items-start flex-wrap"><span className="text-[var(--text-dim)] w-16 shrink-0">plugins</span>{nowU?.plugins.length ? nowU.plugins.map((x) => chip(x, KIND.mcp)) : <span className="text-[var(--text-dim)]">none</span>}</div>
      {legend}
    </div>
  ) : null;
  // The stage explainer is a DOM box now (not canvas-drawn): it never covers the brain.
  const stageBox = bigRef.current && storyOn && story && story.stages[story.active] ? (
    <div data-testid="stage-box" className={`${full ? 'glass-card ' : ''}bg-black/40 border rounded-lg p-2.5 font-mono-tech text-[11px] flex flex-col gap-1`} style={{ borderColor: story.waiting ? COLORS.wait : 'rgba(var(--primary-rgb),0.25)' }}>
      <span className="font-orbitron text-[11px] tracking-widest" style={{ color: story.waiting ? COLORS.wait : 'var(--primary)' }}>{`${story.active + 1} ${story.stages[story.active].label}`.toUpperCase()}</span>
      <span className="text-[var(--text-main)] leading-snug">{explainStage(story.active, story.stages[story.active].detail, story.stages[story.active].uses?.provider || story.provider, story.waiting, story.done)}</span>
    </div>
  ) : null;
  const onMove = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    mouse.current.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    mouse.current.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
  };
  const detail = sel ? (
        <div className={`${full ? 'glass-card ' : ''}bg-black/25 backdrop-blur-sm border border-[rgba(var(--primary-rgb),0.25)] rounded-lg p-2.5 font-mono-tech text-[11px] flex flex-col gap-1`}>
          <div className="flex items-center justify-between">
            <span className="font-orbitron text-[11px] tracking-widest" style={{ color: COLORS[tone] }}>{title}</span>
            <button type="button" onClick={() => select(null)} className="hud-btn px-2 py-0.5 text-[10px]">BACK</button>
          </div>
          {rows.map(([k, v]) => (
            <div key={k} className="flex gap-2"><span className="text-[var(--text-dim)] w-16 shrink-0">{k}</span><span className="text-[var(--text-main)] break-words">{v}</span></div>
          ))}
          {(node?.raw?.approvals || node?.raw?.connect || (node?.kind === 'run' && LIVE.includes(String(node.raw.status)))) && (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {node?.kind === 'run' && LIVE.includes(String(node.raw.status)) && (
                <button type="button" title="Stops this run on the server (run_stop). The run record stays." className="hud-btn px-2 py-0.5 text-[10px]" style={{ color: 'var(--alert)' }} onClick={() => { void companionPost({ action: 'run_stop', id: String(node.raw.id) }).then(() => reloadRef.current()); }}>STOP THIS RUN</button>
              )}
              {node.raw.approvals && (
                <>
                  <a href={`#${node.raw.approvals.place}`} className="hud-btn px-2 py-0.5 text-[10px]">OPEN {node.raw.approvals.label} ({node.raw.approvals.count})</a>
                  <button type="button" className="hud-btn px-2 py-0.5 text-[10px]" onClick={() => document.getElementById('notifBell')?.click()}>OPEN NOTIFY</button>
                </>
              )}
              {node.raw.connect && <a href={`#${node.raw.connect.place}`} className="hud-btn px-2 py-0.5 text-[10px]">{node.raw.connect.label}</a>}
            </div>
          )}
          <div className="flex gap-2">
            <span className="text-[var(--text-dim)] w-16 shrink-0">now</span>
            <span className="text-[var(--text-main)]">
              {doing.length ? doing.map((t) => <div key={t.id} className="text-[var(--accent)]">{t.status.toUpperCase()}: {t.goal.slice(0, 70)}</div>) : 'idle, nothing running'}
            </span>
          </div>
        </div>
      ) : full ? null : (
        <div className="font-mono-tech text-[10px] text-[var(--text-dim)] flex flex-wrap gap-x-3">
          <span style={{ color: COLORS.live }}>● live</span><span style={{ color: COLORS.mock }}>● active</span><span>● off</span><span>◆ agent (dim = draft)</span>{big && <><span>▢ system</span><span>▭ task</span><span>· activity</span></>}
        </div>
      );
  // G: right-click quick actions. Transparent overlay so the cosmos stays visible under it.
  const ctxNode = ctxMenu ? list.find((x) => x.id === ctxMenu.id) : undefined;
  const ctxPlace = ctxMenu ? placeOf(ctxMenu.id) : null;
  const ctxMenuEl = ctxMenu ? (
    <div className="absolute z-20 bg-black/50 backdrop-blur-sm border border-[rgba(var(--primary-rgb),0.35)] rounded-lg p-1.5 flex flex-col gap-1 font-mono-tech text-[10px]" style={{ left: ctxMenu.x + 8, top: ctxMenu.y + 8 }}>
      <div className="text-[var(--text-dim)] px-1">{ctxNode?.name ?? ctxMenu.id}</div>
      {ctxPlace && <a href={`#${ctxPlace}`} className="hud-btn px-2 py-0.5" onClick={() => setCtxMenu(null)}>OPEN {ctxPlace.toUpperCase()}</a>}
      {(ctxNode?.kind === 'provider' || ctxMenu.id === 'core' || ctxMenu.id === 'sys:health') && <button type="button" title="Runs the real smoke test, same as the PROVIDERS tab" className="hud-btn px-2 py-0.5" onClick={() => { setCtxMenu(null); void companionPost({ action: 'smoke_run' }).then(() => reloadRef.current()); }}>RUN HEALTH CHECK</button>}
      {ctxNode?.kind === 'run' && LIVE.includes(String(ctxNode.raw.status)) && <button type="button" className="hud-btn px-2 py-0.5" style={{ color: 'var(--alert)' }} onClick={() => { setCtxMenu(null); void companionPost({ action: 'run_stop', id: String(ctxNode.raw.id) }).then(() => reloadRef.current()); }}>STOP THIS RUN</button>}
      <button type="button" className="hud-btn px-2 py-0.5" onClick={() => setCtxMenu(null)}>CLOSE</button>
    </div>
  ) : null;
  const planetsEl = planetView ? (
    <PlanetOrbit
      space={false}
      planets={planets.length ? planets : planetsFromGraph(buildCosmos({ loaded: {} }))}
      childrenOf={(id: string) => cosmosRef.current?.childrenOf(id) ?? []}
      approveNode={<LocalApprovals bare />}
      filesNode={<PlanetFileList />}
      notified={PLANET_NODE.filter(([node]) => (noticePulseRef.current.get(node) ?? 0) > Date.now()).map(([, planet]) => planet)}
    />
  ) : null;
  if (full) {
    return (
      <div className="cosmos-field absolute inset-0" onMouseMove={onMove}>
        {/* The old neural web is the base of this view: the star field sits behind the canvas so the web, its nodes and
            its links stay readable, and the planets layer paints nothing opaque over them. */}
        {planetView && <div className="cosmos-space cosmos-space-base" aria-hidden="true"><div className="space-nebula" /><div className="space-stars space-stars-far" /><div className="space-stars space-stars-near" /></div>}
        <canvas ref={cv} onClick={onClick} onContextMenu={onContextMenu} onPointerDown={onPointerDown} onPointerMove={onPointerMoveDrag} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} onDoubleClick={onDoubleClick} style={{ touchAction: 'none', position: 'relative', zIndex: 1 }} className="w-full h-full block cursor-grab" aria-label="Providers and agents orbiting JARVIS; drag to rotate, double-click a ring label to zoom its sector, right-click a node for quick actions" />
        {!planetView && <div className="cosmos-core-overlay" aria-hidden="true"><JarvisCore size={190} state={coreState} /></div>}
        {narrow ? (
          <div className="absolute left-2 right-2 bottom-2 flex flex-col gap-2 max-h-[36%] overflow-y-auto pointer-events-auto">{nowPanel}{stageBox}{detail}</div>
        ) : storyOn ? (
          <div className="absolute inset-x-3 bottom-14 grid grid-cols-[1fr_auto_1fr] items-end gap-2 pointer-events-none">
            <div className="pointer-events-auto max-w-[min(420px,32vw)] justify-self-start">{nowPanel}</div>
            <div className="pointer-events-auto w-[min(320px,28vw)] justify-self-center">{stageBox}</div>
            <div className="pointer-events-auto max-w-[min(430px,36vw)] justify-self-end">{detail}</div>
          </div>
        ) : (
          <div className="absolute left-1/2 -translate-x-1/2 bottom-14 w-[min(560px,92%)] pointer-events-auto">{detail}</div>
        )}
        <div className="cosmos-dock pointer-events-auto">
          <div className="glass-card w-full overflow-x-hidden">{storyBar}</div>
        </div>
        {planetsEl}
        {chatOpen && <CosmosChat onClose={() => setChatOpen(false)} />}
        {ctxMenuEl}
      </div>
    );
  }
  return (
    <div className="hud-panel corner-brackets p-3.5 sm:p-4 flex flex-col gap-2">
      <div className="panel-header pb-2 flex items-center justify-between">
        <span className="font-orbitron text-xs font-bold tracking-widest text-[var(--primary)]">NEURAL COSMOS</span>
        <span className="font-mono-tech text-[10px] text-[var(--text-dim)]">{status} . click a node</span>
      </div>
      {storyBar}
      {nowPanel}
      {stageBox}
      <div className="relative">
        {planetView && <div className="cosmos-space cosmos-space-base" aria-hidden="true"><div className="space-nebula" /><div className="space-stars space-stars-far" /><div className="space-stars space-stars-near" /></div>}
        <canvas ref={cv} onClick={onClick} onContextMenu={onContextMenu} onPointerDown={onPointerDown} onPointerMove={onPointerMoveDrag} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} onDoubleClick={onDoubleClick} className="w-full block cursor-grab" style={{ height: big ? 560 : 340, touchAction: 'none', position: 'relative', zIndex: 1 }} data-x="" aria-label="Providers and agents orbiting JARVIS; drag to rotate, double-click a ring label to zoom its sector, right-click a node for quick actions" />
        {!planetView && <div className="cosmos-core-overlay" aria-hidden="true"><JarvisCore size={190} state={coreState} /></div>}
        {planetsEl}
        {ctxMenuEl}
      </div>
      {detail}
    </div>
  );
}
