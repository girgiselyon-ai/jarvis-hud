/**
 * Projects: JARVIS keeps one folder per project instead of fixed sections.
 * Everything starts empty and lives in this browser until a storage layer is
 * added; nothing about the user is seeded here.
 */
import { planAdoption, isRetiredAgent } from './roster';
import { entryHash, planCatalogSync } from './catalog-sync';
import { reportResult } from './toast';
import { useSyncExternalStore } from 'react';
import { forgetMatches } from '../../api/_lib/data/forget';

export type MemoryCategory =
  | 'personal_context'
  | 'preferences'
  | 'projects'
  | 'technical_decisions'
  | 'tasks_goals'
  | 'conversation_summaries';
export const MEMORY_CATEGORIES: ReadonlyArray<{ id: MemoryCategory; label: string }> = [
  { id: 'personal_context', label: 'Personal' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'projects', label: 'Projects' },
  { id: 'technical_decisions', label: 'Technical' },
  { id: 'tasks_goals', label: 'Tasks' },
  { id: 'conversation_summaries', label: 'Summaries' },
];
export type OpMode = 'standard' | 'deep_thinking' | 'automatic';
export type CaptureMode = 'automatic' | 'approval_required' | 'manual_only';
export type FactSource = 'user' | 'jarvis_approved' | 'jarvis_auto';

export interface ProjectFact {
  id: string;
  text: string;
  at: string;
  category?: MemoryCategory;
  importance?: number;
  tags?: string[];
  source?: FactSource;
}
export interface FactMeta {
  category?: MemoryCategory;
  importance?: number;
  tags?: string[];
}

export interface ProjectBrief { goal?: string; audience?: string; constraints?: string; deadline?: string }
export type StepStatus = 'todo' | 'doing' | 'done';
export interface PlanStep { id: string; title: string; status: StepStatus; due?: string }
export interface Decision { id: string; text: string; why?: string; at: string; by: 'user' | 'jarvis' }
export interface PlanDraft { steps: PlanStep[]; note?: string; at: string }
export type ProjectStatus = 'active' | 'paused' | 'archived';
export interface ProjectDetails {
  /** What the project is for: goal, audience, constraints, deadline. */
  brief?: ProjectBrief;
  /** Where things stand, in the user's or JARVIS's words. */
  statusNote?: string;
  /** The steps the user adopted. */
  plan?: PlanStep[];
  /** A plan JARVIS drafted. It does nothing until the user adopts it. */
  planDraft?: PlanDraft | null;
  status?: ProjectStatus;
  contextSummary?: string;
  techStack?: string[];
  /** The user's latest action on this project (adopted/discarded a plan, saved status). A system record so JARVIS can acknowledge it. */
  lastEvent?: { text: string; at: string };
  goals?: string[];
  /** Free notes the user writes. Data, never instructions. */
  notes?: string;
  /** Decisions the user approved, and the ones JARVIS proposed that still wait. */
  decisions?: Decision[];
  decisionDrafts?: Decision[];
  /** This project's folder on the user's Drive (JARVIS/<name>). Created only when the user presses CREATE FOLDER. */
  driveFolder?: { id: string; name: string };
}
export interface Project extends ProjectDetails {
  id: string;
  name: string;
  note: string;
  createdAt: string;
  facts: ProjectFact[];
}

const STORAGE_KEY = 'jarvis.projects.v1';
const ACTIVE_KEY = 'jarvis.active-project.v1';

export type RegistryKind = 'skill' | 'agent' | 'plugin';
export type RegistryStatus = 'draft' | 'approved' | 'disabled';
export interface RegistryItem {
  id: string;
  kind: RegistryKind;
  name: string;
  description: string;
  status: RegistryStatus;
  /** Agents and plugins only: provider-agnostic connection details. authRef names a server-side secret, never the key. */
  provider?: string;
  model?: string;
  endpoint?: string;
  authRef?: string;
  /** Base-library items: where the text came from, its license, and what it still needs before it can run. */
  catalogId?: string;
  summary?: string;
  source?: string;
  license?: string;
  needs?: 'mcp' | 'runner';
  /** Content hash of the catalog entry at import/sync time; a mismatch with the item's own content hash means the user customized their copy. */
  catalogRev?: string;
  /** Suggested step budget when this agent runs; the runner clamps it to its own limits. */
  maxSteps?: number;
  createdAt: string;
  approvedAt?: string;
}
const REGISTRY_KEY = 'jarvis.registry.v1';
let registry: RegistryItem[] = [];

export interface MemoryProposal {
  id: string;
  projectId: string;
  projectName: string;
  text: string;
  at: string;
  category?: MemoryCategory;
  importance?: number;
  tags?: string[];
  /** When set, approving edits this existing fact instead of adding a new one. */
  updateId?: string;
}
export interface AuditEntry {
  id: string;
  at: string;
  actor: 'user' | 'jarvis';
  action: string;
  detail: string;
}
type UndoStep =
  | { kind: 'added' | 'removed' | 'edited'; projectId: string; fact: ProjectFact; label: string }
  | { kind: 'project_deleted' | 'project_edited'; projectId: string; project: Project; wasActive: boolean; label: string };
const MEM_KEY = 'jarvis.memctl.v1';
let proposals: MemoryProposal[] = [];
let captureMode: CaptureMode = 'approval_required';
let opMode: OpMode = 'automatic';
let idleMinutes = 30;
let autoTitle = true;
const isOp = (v: unknown): v is OpMode => v === 'standard' || v === 'deep_thinking' || v === 'automatic';
let audit: AuditEntry[] = [];
let undoStack: UndoStep[] = [];

export interface ConvoMessage {
  role: 'user' | 'jarvis';
  text: string;
  at: string;
  /** How the brain was routed for this reply. */
  route?: string;
  /** Stage 13/14: where the facts came from, action claims no tool confirmed, and the one clarifying question. */
  honesty?: { source: string | null; flags: string[]; question?: string | null };
  /** The tool events this reply actually ran, in order: name, status, how long, which round. */
  steps?: Array<{ name: string; status: string; ms: number; round: number }>;
  /** The turn id the server-side trace was written under, so the events can be read back later. */
  traceId?: string;
}
export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ConvoMessage[];
  /** True once the title was set by the model or renamed by the user. */
  titled?: boolean;
  /** The project this chat belongs to. null = a general chat; missing = a chat from before projects owned chats (behaves as before). */
  projectId?: string | null;
}
let convos: Conversation[] = [];
let activeConvoId: string | null = null;

function log(actor: AuditEntry['actor'], action: string, detail: string): void {
  audit = [{ id: newId('aud'), at: new Date().toISOString(), actor, action, detail }, ...audit].slice(0, 100);
}

let projects: Project[] = [];
let activeId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

let pushTimer: number | undefined;
let remoteAvailable = true;
export type SyncStatus = 'checking' | 'locked' | 'synced' | 'offline';
let syncStatus: SyncStatus = 'checking';
export function getSyncStatus(): SyncStatus {
  return syncStatus;
}
function setSync(next: SyncStatus): void {
  if (syncStatus !== next) {
    syncStatus = next;
    emit();
  }
}
const CSRF_KEY = 'jarvis.csrf.v1';

export function storedPasscode(): string {
  try {
    return window.sessionStorage.getItem(CSRF_KEY) ?? '';
  } catch {
    return '';
  }
}

export function clearPasscode(): void {
  try {
    window.sessionStorage.removeItem(CSRF_KEY);
  } catch {
    /* ignore */
  }
}

export function hasPasscode(): boolean {
  return !!storedPasscode();
}

/** Opens a server session with the passcode. The cookie is HttpOnly; only the CSRF token is kept in this tab. */
export async function login(code: string): Promise<'ok' | 'bad' | 'limited' | 'error'> {
  try {
    const r = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'login', passcode: code.trim() }),
    });
    if (r.status === 429) return 'limited';
    if (r.status === 401) return 'bad';
    if (!r.ok) return 'error';
    const j = (await r.json()) as { csrf: string };
    window.sessionStorage.setItem(CSRF_KEY, j.csrf);
    return 'ok';
  } catch {
    return 'error';
  }
}

/** Checks for a live session and restores the CSRF token. */
export async function checkSession(): Promise<'ok' | 'bad' | 'error'> {
  try {
    const r = await fetch('/api/auth');
    if (r.status === 401) {
      clearPasscode();
      return 'bad';
    }
    if (!r.ok) return 'error';
    const j = (await r.json()) as { csrf: string; idleMinutes?: number };
    window.sessionStorage.setItem(CSRF_KEY, j.csrf);
    if (j.idleMinutes) idleMinutes = j.idleMinutes;
    return 'ok';
  } catch {
    return 'error';
  }
}

/** Explicit logout only reports success after the server confirms revocation. */
export async function logoutSession(): Promise<void> {
  const r = await fetch('/api/auth', {
    method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ action: 'lock' }),
  });
  if (!r.ok && r.status !== 401) throw new Error('Could not confirm logout. Check your connection and try again.');
  clearPasscode();
  // Drop account-scoped UI state from memory by reloading after confirmed revocation.
  window.location.reload();
}

/** Ends the session on the server and reloads to the lock screen. */
export async function lockNow(everywhere = false): Promise<void> {
  try {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ action: everywhere ? 'revoke_all' : 'lock' }),
    });
  } catch {
    /* ignore */
  }
  clearPasscode();
  window.location.reload();
}

/** Used by the memory panel when the link is locked. */
export async function setPasscode(code: string): Promise<boolean> {
  if ((await login(code)) !== 'ok') return false;
  remoteAvailable = true;
  await syncProjects();
  return remoteAvailable;
}

export function authHeaders(): Record<string, string> {
  const t = storedPasscode();
  return t ? { 'x-csrf-token': t } : {};
}

function pushRemote(): void {
  if (!remoteAvailable) return;
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    fetch('/api/memory', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ data: { projects, activeId, registry, proposals, audit, convos, activeConvoId, captureMode, opMode, idleMinutes, autoTitle } }),
    })
      .then((r) => {
        if (r.status === 401) {
          clearPasscode();
          window.location.reload();
        }
        if (r.status === 503) remoteAvailable = false;
      })
      .catch(() => undefined);
  }, 800);
}

/** Pulls shared memory from the server. Remote wins when it has projects. */
export async function syncProjects(): Promise<void> {
  try {
    const r = await fetch('/api/memory', { headers: authHeaders() });
    if (!r.ok) {
      if (r.status === 503 || r.status === 401) remoteAvailable = false;
      setSync(r.status === 401 ? 'locked' : 'offline');
      return;
    }
    setSync('synced');
    const j = (await r.json()) as { data: { projects?: Project[]; activeId?: string | null; registry?: RegistryItem[]; proposals?: MemoryProposal[]; audit?: AuditEntry[]; convos?: Conversation[]; activeConvoId?: string | null; captureMode?: CaptureMode; opMode?: OpMode; idleMinutes?: number; autoTitle?: boolean } | null };
    const remote = j.data;
    if (remote && typeof remote.idleMinutes === 'number') idleMinutes = remote.idleMinutes;
    if (remote && typeof remote.autoTitle === 'boolean') autoTitle = remote.autoTitle;
    if (remote && isOp(remote.opMode)) {
      opMode = remote.opMode;
      saveMemCtl();
      emit();
    }
    if (remote && (remote.captureMode === 'automatic' || remote.captureMode === 'approval_required' || remote.captureMode === 'manual_only')) {
      captureMode = remote.captureMode;
      saveMemCtl();
      emit();
    }
    if (remote && Array.isArray(remote.convos)) {
      convos = remote.convos;
      activeConvoId = convos.some((c) => c.id === remote.activeConvoId) ? (remote.activeConvoId ?? null) : (convos[0]?.id ?? null);
      saveMemCtl();
      emit();
    }
    if (remote && (Array.isArray(remote.proposals) || Array.isArray(remote.audit))) {
      if (Array.isArray(remote.proposals)) proposals = remote.proposals;
      if (Array.isArray(remote.audit)) audit = remote.audit;
      saveMemCtl();
      emit();
    }
    if (remote && Array.isArray(remote.registry) && remote.registry.length > 0) {
      registry = remote.registry;
      try {
        window.localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
      } catch {
        /* ignore */
      }
      emit();
    }
    if (remote && Array.isArray(remote.projects) && remote.projects.length > 0) {
      projects = remote.projects;
      activeId = projects.some((p) => p.id === remote.activeId) ? (remote.activeId ?? null) : (projects[0]?.id ?? null);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
        window.localStorage.setItem(ACTIVE_KEY, activeId ?? '');
      } catch {
        /* ignore */
      }
      emit();
    } else if (projects.length > 0) {
      pushRemote();
    }
  } catch {
    setSync('offline');
  }
}

function saveMemCtl(): void {
  try {
    window.localStorage.setItem(MEM_KEY, JSON.stringify({ proposals, audit, convos, activeConvoId, captureMode, opMode, idleMinutes, autoTitle }));
  } catch {
    /* ignore */
  }
}

function persist(): void {
  pushRemote();
  saveMemCtl();
  try {
    window.localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    window.localStorage.setItem(ACTIVE_KEY, activeId ?? '');
  } catch {
    /* storage can be unavailable; the session still works in memory */
  }
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function loadProjects(): void {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Project[]) : [];
    projects = Array.isArray(parsed) ? parsed : [];
    const mc = window.localStorage.getItem(MEM_KEY);
    if (mc) {
      const parsedMc = JSON.parse(mc) as { proposals?: MemoryProposal[]; audit?: AuditEntry[] };
      proposals = Array.isArray(parsedMc.proposals) ? parsedMc.proposals : [];
      audit = Array.isArray(parsedMc.audit) ? parsedMc.audit : [];
      const pc = parsedMc as { convos?: Conversation[]; activeConvoId?: string | null; captureMode?: CaptureMode; opMode?: OpMode; idleMinutes?: number; autoTitle?: boolean };
      if (isOp(pc.opMode)) opMode = pc.opMode;
      if (typeof pc.idleMinutes === 'number') idleMinutes = pc.idleMinutes;
      if (typeof pc.autoTitle === 'boolean') autoTitle = pc.autoTitle;
      if (pc.captureMode === 'automatic' || pc.captureMode === 'approval_required' || pc.captureMode === 'manual_only') captureMode = pc.captureMode;
      convos = Array.isArray(pc.convos) ? pc.convos : [];
      activeConvoId = convos.some((c) => c.id === pc.activeConvoId) ? (pc.activeConvoId ?? null) : (convos[0]?.id ?? null);
    }
    const reg = window.localStorage.getItem(REGISTRY_KEY);
    registry = reg ? (JSON.parse(reg) as RegistryItem[]) : [];
    const stored = window.localStorage.getItem(ACTIVE_KEY) ?? '';
    activeId = projects.some((project) => project.id === stored) ? stored : (projects[0]?.id ?? null);
  } catch {
    projects = [];
    activeId = null;
  }
  emit();
}

export function listProjects(): Project[] {
  return projects;
}

export function getActiveProject(): Project | null {
  return projects.find((project) => project.id === activeId) ?? null;
}

/** The project the current chat works in. A project chat is pinned to its project, a general chat has none (its memory goes to Core), an older chat follows the active project as before. */
export function chatProject(): Project | null {
  const convo = activeConversation();
  if (convo && convo.projectId === null) return null;
  if (convo && typeof convo.projectId === 'string') return projects.find((p) => p.id === convo.projectId) ?? null;
  return getActiveProject();
}
/** True when the current chat is a general one (no project): memory proposals go to Core. */
export function isGeneralChat(): boolean {
  return activeConversation()?.projectId === null;
}

export function createProject(name: string, note = '', details: ProjectDetails = {}): Project {
  const trimmed = name.trim();
  const project: Project = {
    id: newId('prj'),
    name: trimmed || 'Untitled project',
    note: note.trim(),
    createdAt: new Date().toISOString(),
    facts: [],
    status: 'active',
    ...cleanDetails(details),
  };
  projects = [...projects, project];
  activeId = project.id;
  persist();
  emit();
  return project;
}

function cleanList(v: unknown, max: number): string[] {
  return Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, max) : [];
}
const STEP_STATES: StepStatus[] = ['todo', 'doing', 'done'];
function cleanSteps(v: unknown): PlanStep[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 40).map((x) => {
    const o = (typeof x === 'string' ? { title: x } : x) as Record<string, unknown>;
    const title = String(o?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const status = STEP_STATES.includes(o?.status as StepStatus) ? (o.status as StepStatus) : 'todo';
    const due = typeof o?.due === 'string' && o.due.trim() ? o.due.trim().slice(0, 20) : undefined;
    return title ? { id: typeof o?.id === 'string' && o.id ? o.id.slice(0, 40) : newId('step'), title, status, ...(due ? { due } : {}) } : null;
  }).filter((x): x is PlanStep => x !== null);
}
function cleanBrief(b: ProjectBrief): ProjectBrief {
  const out: ProjectBrief = {};
  for (const k of ['goal', 'audience', 'constraints', 'deadline'] as const) if (typeof b[k] === 'string' && b[k]!.trim()) out[k] = b[k]!.trim().slice(0, 400);
  return out;
}
function cleanDecisions(v: unknown, max: number): Decision[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, max).map((x) => {
    const o = x as Record<string, unknown>;
    const text = String(o?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const why = String(o?.why ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    return text ? { id: typeof o?.id === 'string' && o.id ? o.id.slice(0, 40) : newId('dec'), text, ...(why ? { why } : {}), at: typeof o?.at === 'string' && o.at ? o.at : new Date().toISOString(), by: o?.by === 'jarvis' ? 'jarvis' as const : 'user' as const } : null;
  }).filter((x): x is Decision => x !== null);
}
function cleanDetails(d: ProjectDetails): ProjectDetails {
  const out: ProjectDetails = {};
  if (d.brief) out.brief = cleanBrief(d.brief);
  if (typeof d.statusNote === 'string') out.statusNote = d.statusNote.trim().slice(0, 600);
  if (d.plan) out.plan = cleanSteps(d.plan);
  if (d.planDraft === null) out.planDraft = null;
  else if (d.planDraft) out.planDraft = { steps: cleanSteps(d.planDraft.steps), note: d.planDraft.note?.trim().slice(0, 600), at: d.planDraft.at || new Date().toISOString() };
  if (d.status === 'active' || d.status === 'paused' || d.status === 'archived') out.status = d.status;
  if (typeof d.contextSummary === 'string') out.contextSummary = d.contextSummary.trim().slice(0, 600);
  if (d.lastEvent && typeof d.lastEvent.text === 'string') out.lastEvent = { text: d.lastEvent.text.slice(0, 300), at: d.lastEvent.at || new Date().toISOString() };
  if (typeof d.notes === 'string') out.notes = d.notes.slice(0, 6000);
  if (d.driveFolder && typeof d.driveFolder.id === 'string' && /^[\w-]{5,100}$/.test(d.driveFolder.id)) out.driveFolder = { id: d.driveFolder.id, name: String(d.driveFolder.name ?? '').slice(0, 60) };
  if (d.decisions) out.decisions = cleanDecisions(d.decisions, 100);
  if (d.decisionDrafts) out.decisionDrafts = cleanDecisions(d.decisionDrafts, 10);
  if (d.techStack) out.techStack = cleanList(d.techStack, 12);
  if (d.goals) out.goals = cleanList(d.goals, 10);
  return out;
}

/** Edits a project's description and details. Logged in the audit trail. */
export function updateProject(reference: string, patch: ProjectDetails & { name?: string; note?: string }, actor: 'user' | 'jarvis' = 'user'): Project | null {
  const target = findProject(reference);
  if (!target) return null;
  const cd = cleanDetails(patch);
  const next: Project = {
    ...target,
    ...cd,
    ...(cd.brief ? { brief: { ...(target.brief ?? {}), ...cd.brief } } : {}),
    ...(patch.name?.trim() ? { name: patch.name.trim() } : {}),
    ...(typeof patch.note === 'string' ? { note: patch.note.trim() } : {}),
  };
  undoStack = [...undoStack, { kind: 'project_edited' as const, projectId: target.id, project: target, wasActive: activeId === target.id, label: `edit of project ${target.name}` }].slice(-20);
  projects = projects.map((p) => (p.id === target.id ? next : p));
  log(actor, 'project.update', next.name);
  persist();
  emit();
  return next;
}

/** Finds a project by id or by name (case-insensitive). */
/** JARVIS drafts a plan. It only becomes the project's plan when the user adopts it. */
export function draftPlan(steps: unknown, note: string | undefined, reference?: string): Project | null {
  const target = reference ? findProject(reference) : chatProject();
  const clean = cleanSteps(steps);
  if (!target || clean.length === 0) return null;
  return updateProject(target.id, { planDraft: { steps: clean, note, at: new Date().toISOString() } }, 'jarvis');
}
export function adoptPlanDraft(id: string): boolean {
  const t = projects.find((p) => p.id === id);
  if (!t?.planDraft) return false;
  updateProject(id, { plan: t.planDraft.steps, planDraft: null, ...(t.planDraft.note ? { statusNote: t.planDraft.note } : {}) }, 'user');
  noteProjectEvent(id, `Plan adopted by the user: ${t.planDraft.steps.length} steps are now the active plan.`);
  reportResult(`Plan recorded for ${t.name}: ${t.planDraft.steps.length} steps are now active.`);
  return true;
}
export function discardPlanDraft(id: string): void {
  if (projects.find((p) => p.id === id)?.planDraft) {
    updateProject(id, { planDraft: null }, 'user');
    noteProjectEvent(id, 'The user discarded the drafted plan. No plan is active.');
    reportResult('Plan draft discarded. Nothing was changed in the project.');
  }
}
/** Records something the USER did on a project: JARVIS sees it in its next reply context and the chat shows a code-written note (not a model reply). */
export function noteProjectEvent(id: string, text: string): void {
  const t = projects.find((p) => p.id === id);
  if (!t) return;
  const at = new Date().toISOString();
  projects = projects.map((p) => (p.id === id ? { ...p, lastEvent: { text, at } } : p));
  const cur = activeConversation();
  const target = cur && cur.projectId === id ? cur : convos.filter((c) => c.projectId === id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (target) convos = convos.map((c) => (c.id === target.id ? { ...c, updatedAt: at, messages: [...c.messages, { role: 'jarvis' as const, text: `[SYSTEM NOTE] ${text}`, at, route: 'system' }].slice(-100) } : c));
  persist();
  emit();
}

export type DueState = 'overdue' | 'today' | 'soon' | 'later' | 'none';
/** due is a YYYY-MM-DD day. Compared by calendar day in local time; anything unparseable is 'none'. */
export function dueState(due: string | undefined, now = new Date()): DueState {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due ?? '');
  if (!m) return 'none';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((d.getTime() - t.getTime()) / 86400000);
  return days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 2 ? 'soon' : 'later';
}
export interface DueItem { projectId: string; projectName: string; step: PlanStep; state: DueState }
/** Open steps of active projects that are overdue, due today or due within 2 days, most urgent first. */
export function dueSteps(now = new Date()): DueItem[] {
  const rank: Record<DueState, number> = { overdue: 0, today: 1, soon: 2, later: 3, none: 4 };
  const out: DueItem[] = [];
  for (const p of projects) {
    if ((p.status ?? 'active') !== 'active') continue;
    for (const step of p.plan ?? []) {
      if (step.status === 'done') continue;
      const state = dueState(step.due, now);
      if (state === 'overdue' || state === 'today' || state === 'soon') out.push({ projectId: p.id, projectName: p.name, step, state });
    }
  }
  return out.sort((a, b) => rank[a.state] - rank[b.state] || (a.step.due ?? '').localeCompare(b.step.due ?? ''));
}
export interface ActivityItem { at: string; kind: 'chat' | 'change' | 'memory'; text: string }
/** What happened in one project, from records already stored: its chats and the audit entries that name it. No model call. */
export function projectActivity(p: Project, limit = 25): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const c of convos) if (c.projectId === p.id && c.messages.length) items.push({ at: c.updatedAt, kind: 'chat', text: `chat "${c.title}" (${c.messages.length} messages)` });
  for (const a of audit) {
    const named = a.detail === p.name || a.detail.startsWith(`${p.name}: `);
    if (!named) continue;
    const memory = a.action.startsWith('memory.');
    items.push({ at: a.at, kind: memory ? 'memory' : 'change', text: `${a.actor === 'jarvis' ? 'JARVIS' : 'you'} . ${a.action}${a.detail.length > p.name.length ? ' . ' + a.detail.slice(p.name.length + 2, p.name.length + 90) : ''}` });
  }
  if (p.lastEvent) items.push({ at: p.lastEvent.at, kind: 'change', text: p.lastEvent.text });
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** JARVIS proposes a decision to record. It is only a draft until the user approves it. */
export function proposeDecision(text: string, why: string | undefined, reference?: string): Project | null {
  const target = reference ? findProject(reference) : chatProject();
  const d = cleanDecisions([{ text, why, by: 'jarvis' }], 1);
  if (!target || d.length === 0) return null;
  return updateProject(target.id, { decisionDrafts: [...(target.decisionDrafts ?? []), ...d] }, 'jarvis');
}
/** The user records a decision directly. */
export function addDecision(projectId: string, text: string, why?: string): boolean {
  const t = findProject(projectId);
  const d = cleanDecisions([{ text, why, by: 'user' }], 1);
  if (!t || d.length === 0) return false;
  updateProject(t.id, { decisions: [...(t.decisions ?? []), ...d] }, 'user');
  return true;
}
export function approveDecision(projectId: string, id: string): boolean {
  const t = findProject(projectId);
  const d = t?.decisionDrafts?.find((x) => x.id === id);
  if (!t || !d) return false;
  updateProject(t.id, { decisions: [...(t.decisions ?? []), { ...d, by: 'jarvis' }], decisionDrafts: (t.decisionDrafts ?? []).filter((x) => x.id !== id) }, 'user');
  noteProjectEvent(t.id, `Decision recorded by the user: ${d.text.slice(0, 120)}`);
  reportResult(`Decision recorded in ${t.name}: ${d.text.slice(0, 80)}`);
  return true;
}
export function rejectDecision(projectId: string, id: string): void {
  const t = findProject(projectId);
  if (t?.decisionDrafts?.some((x) => x.id === id)) { updateProject(t.id, { decisionDrafts: t.decisionDrafts.filter((x) => x.id !== id) }, 'user'); reportResult('Decision draft rejected. Nothing was recorded.'); }
}
export function removeDecision(projectId: string, id: string): void {
  const t = findProject(projectId);
  if (t?.decisions?.some((x) => x.id === id)) updateProject(t.id, { decisions: t.decisions.filter((x) => x.id !== id) }, 'user');
}

export interface ProjectBriefing {
  brief: ProjectBrief;
  where: string;
  next: PlanStep[];
  done: number;
  total: number;
  chats: Array<{ id: string; title: string; updatedAt: string; last: string }>;
  lastActivity: string;
  waitingProposals: number;
  draftWaiting: boolean;
  flags: string[];
}
const realText = (t: string): boolean => !!t && !t.startsWith('[') && !t.includes('<<<PAGE TEXT');
/** Everything JARVIS and the user need to pick a project back up, computed from stored data only. No model call. */
export function projectBriefing(p: Project): ProjectBriefing {
  const ov = projectOverview(p);
  const chats = convos
    .filter((c) => c.projectId === p.id && c.messages.length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 3)
    .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, last: ([...c.messages].reverse().find((m) => m.role === 'user' && realText(m.text))?.text ?? '').replace(/\s+/g, ' ').slice(0, 120) }));
  const flags: string[] = [];
  if (!p.brief || !Object.keys(p.brief).length) flags.push('no brief yet');
  if (ov.total === 0 && !p.planDraft) flags.push('no plan yet');
  if (ov.total > 0 && !(p.plan ?? []).some((x) => x.status === 'doing') && ov.done < ov.total) flags.push('no step is in progress');
  if (ov.total > 0 && ov.done === ov.total) flags.push('every step is done');
  if (!p.statusNote) flags.push('where it stands is not written');
  return {
    brief: p.brief ?? {},
    where: ov.where,
    next: ov.next,
    done: ov.done,
    total: ov.total,
    chats,
    lastActivity: chats[0]?.updatedAt ?? '',
    waitingProposals: proposals.filter((x) => x.projectId === p.id).length,
    draftWaiting: !!p.planDraft,
    flags,
  };
}

/** Where a project stands and what comes next, from the adopted plan only. */
export function projectOverview(p: Project): { where: string; next: PlanStep[]; done: number; total: number } {
  const steps = p.plan ?? [];
  return { where: p.statusNote ?? '', next: steps.filter((x) => x.status !== 'done').slice(0, 3), done: steps.filter((x) => x.status === 'done').length, total: steps.length };
}

export function findProject(reference: string): Project | null {
  const needle = reference.trim().toLowerCase();
  if (!needle) return null;
  return (
    projects.find((project) => project.id === needle) ??
    projects.find((project) => project.name.toLowerCase() === needle) ??
    projects.find((project) => project.name.toLowerCase().includes(needle)) ??
    null
  );
}

export function switchProject(reference: string, moveChat = false): Project | null {
  const project = findProject(reference);
  if (!project) return null;
  activeId = project.id;
  // The person switching in the UI lands in that project's latest chat (or a fresh one on the next message). A model-driven switch never moves the chat under the user.
  if (moveChat) activeConvoId = convos.find((c) => c.projectId === project.id)?.id ?? null;
  persist();
  emit();
  return project;
}

export function rememberFact(text: string, reference?: string, meta: FactMeta = {}, source: FactSource = 'user'): ProjectFact | null {
  const target = reference ? findProject(reference) : chatProject();
  const trimmed = text.trim();
  if (!target || !trimmed) return null;
  const fact: ProjectFact = { id: newId('fact'), text: trimmed, at: new Date().toISOString(), ...cleanMeta(meta), source };
  projects = projects.map((project) =>
    project.id === target.id ? { ...project, facts: [...project.facts, fact] } : project,
  );
  undoStack = [...undoStack, { kind: 'added' as const, projectId: target.id, fact, label: fact.text }].slice(-20);
  log(source === 'user' ? 'user' : 'jarvis', 'memory.add', `${target.name}: ${fact.text}`);
  persist();
  emit();
  return fact;
}

export function forgetFact(factId: string): boolean {
  const target = getActiveProject();
  if (!target) return false;
  const before = target.facts.length;
  const removed = target.facts.find((fact) => fact.id === factId);
  if (removed) {
    undoStack = [...undoStack, { kind: 'removed' as const, projectId: target.id, fact: removed, label: removed.text }].slice(-20);
    log('user', 'memory.remove', `${target.name}: ${removed.text}`);
  }
  projects = projects.map((project) =>
    project.id === target.id
      ? { ...project, facts: project.facts.filter((fact) => fact.id !== factId) }
      : project,
  );
  persist();
  emit();
  return projects.find((project) => project.id === target.id)?.facts.length !== before;
}

export function deleteProject(reference: string): boolean {
  const project = findProject(reference);
  if (!project) return false;
  undoStack = [...undoStack, { kind: 'project_deleted' as const, projectId: project.id, project, wasActive: activeId === project.id, label: `deleted project ${project.name}` }].slice(-20);
  log('user', 'project.delete', project.name);
  projects = projects.filter((item) => item.id !== project.id);
  if (activeId === project.id) activeId = projects[0]?.id ?? null;
  persist();
  emit();
  return true;
}

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'to', 'of', 'and', 'or', 'for', 'in', 'on', 'it', 'my', 'me', 'i', 'you', 'what', 'how', 'do', 'does', 'that', 'this', 'with']);
function terms(q: string): string[] {
  return q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w));
}
function score(fact: ProjectFact, words: string[]): number {
  const hay = `${fact.text} ${(fact.tags ?? []).join(' ')} ${fact.category ?? ''}`.toLowerCase();
  let hits = 0;
  for (const w of words) if (hay.includes(w)) hits += 1;
  const age = (Date.now() - Date.parse(fact.at)) / 86_400_000;
  return hits * 3 + (fact.importance ?? 3) + Math.max(0, 1 - age / 60);
}
const label = (f: ProjectFact): string => `${f.text}${f.category ? ` [${f.category}]` : ''}`;

/** What the brain is told about the current project: the most relevant facts for this query, not the whole folder. */
export function projectContext(query = ''): { name: string; note: string; facts: string[]; status?: string; contextSummary?: string; techStack?: string[]; goals?: string[]; brief?: ProjectBrief; statusNote?: string; plan?: Array<{ title: string; status: string; due?: string }>; recentChats?: Array<{ title: string; last: string; at: string }>; lastEvent?: { text: string; at: string }; notes?: string; decisions?: Array<{ text: string; why?: string }> } | null {
  const project = chatProject();
  if (!project) return null;
  const words = terms(query);
  const ranked = [...project.facts].sort((a, b) => score(b, words) - score(a, words));
  const top = ranked.slice(0, 12);
  for (const f of project.facts) if ((f.importance ?? 3) >= 5 && !top.includes(f)) top.push(f);
  return { name: project.name, note: project.note, facts: top.map(label), status: project.status, contextSummary: project.contextSummary, techStack: project.techStack, goals: project.goals, brief: project.brief, statusNote: project.statusNote, plan: (project.plan ?? []).filter((x) => x.status !== 'done').slice(0, 8).map(({ title, status, due }) => ({ title, status, due })), notes: project.notes ? project.notes.slice(0, 1200) : undefined, decisions: (project.decisions ?? []).slice(-8).map((d) => ({ text: d.text, why: d.why })), lastEvent: project.lastEvent, recentChats: projectBriefing(project).chats.map((c) => ({ title: c.title, last: c.last, at: c.updatedAt })) };
}

export function searchMemory(query: string, limit = 8): Array<{ id: string; project: string; text: string; category?: MemoryCategory; importance?: number; tags?: string[] }> {
  const words = terms(query);
  const convo = activeConversation();
  const scope = convo && convo.projectId === null ? [] : convo && typeof convo.projectId === 'string' ? projects.filter((p) => p.id === convo.projectId) : projects;
  const all = scope.flatMap((p) => p.facts.map((f) => ({ p, f })));
  const matched = words.length === 0 ? all : all.filter(({ f }) => words.some((w) => `${f.text} ${(f.tags ?? []).join(' ')} ${f.category ?? ''}`.toLowerCase().includes(w)));
  return matched
    .sort((a, b) => score(b.f, words) - score(a.f, words))
    .slice(0, limit)
    .map(({ p, f }) => ({ id: f.id, project: p.name, text: f.text, category: f.category, importance: f.importance, tags: f.tags }));
}

export function listAllFacts(): Array<{ project: Project; fact: ProjectFact }> {
  return projects.flatMap((project) => project.facts.map((fact) => ({ project, fact })));
}

/** Facts a plain request to forget names, with the reason each one is on the list. Nothing is deleted here. */
export function forgetFacts(query: string): Array<{ id: string; project: string; text: string; why: string }> {
  const rows = listAllFacts().map(({ project, fact }) => ({ text: fact.text, project, fact }));
  return forgetMatches(rows, query).map(({ row, why }) => ({ id: row.fact.id, project: row.project.name, text: row.fact.text, why }));
}

function cleanMeta(m: FactMeta): FactMeta {
  const out: FactMeta = {};
  if (m.category && MEMORY_CATEGORIES.some((c) => c.id === m.category)) out.category = m.category;
  const imp = Number(m.importance);
  if (Number.isFinite(imp) && imp >= 1) out.importance = Math.min(5, Math.round(imp));
  if (Array.isArray(m.tags)) out.tags = m.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 8);
  return out;
}

export function getIdleMinutes(): number {
  return idleMinutes;
}
export function setIdleMinutes(n: number): void {
  idleMinutes = Math.min(240, Math.max(5, Math.round(n) || 30));
  saveMemCtl();
  persist();
  emit();
}
export function getAutoTitle(): boolean {
  return autoTitle;
}
export function setAutoTitle(on: boolean): void {
  autoTitle = on;
  saveMemCtl();
  persist();
  emit();
}

/** Downloads the whole workspace (projects, memory, conversations, registry, settings) as one JSON file. No secrets are in it. */
export async function exportWorkspace(): Promise<boolean> {
  try {
    const r = await fetch('/api/memory?view=export', { headers: authHeaders() });
    if (!r.ok) return false;
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `jarvis-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return true;
  } catch {
    return false;
  }
}

export interface ImportCounts {
  projects: number;
  memories: number;
  conversations: number;
  registry: number;
}
/** Checks a bundle on the server without changing anything. */
export async function previewImport(bundle: unknown): Promise<{ ok: boolean; counts?: ImportCounts; error?: string }> {
  return importCall(bundle, true);
}
/** Replaces the workspace with the bundle. The server keeps a snapshot of the old one first. */
export async function applyImport(bundle: unknown): Promise<{ ok: boolean; counts?: ImportCounts; error?: string }> {
  const res = await importCall(bundle, false);
  if (res.ok) await syncProjects();
  return res;
}
async function importCall(bundle: unknown, dryRun: boolean): Promise<{ ok: boolean; counts?: ImportCounts; error?: string }> {
  try {
    const r = await fetch('/api/memory?view=import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ bundle, dryRun }),
    });
    const j = (await r.json()) as { counts?: ImportCounts; error?: string };
    return r.ok ? { ok: true, counts: j.counts } : { ok: false, error: j.error ?? 'import refused' };
  } catch {
    return { ok: false, error: 'link unavailable' };
  }
}

export interface HealthReport {
  ok: boolean;
  db: { pingMs: number; counts: Record<string, number> };
  sessions: number;
  env: { groq: boolean; mongo: boolean; passcode: boolean };
  models: { standard: string; deep: string; stt: string; tts: string };
  at: string;
}
export async function fetchHealth(): Promise<HealthReport | null> {
  try {
    const r = await fetch('/api/memory?view=health', { headers: authHeaders() });
    return r.ok ? ((await r.json()) as HealthReport) : null;
  } catch {
    return null;
  }
}

export function getOpMode(): OpMode {
  return opMode;
}
export function setOpMode(mode: OpMode): void {
  opMode = mode;
  saveMemCtl();
  persist();
  emit();
}
export function getCaptureMode(): CaptureMode {
  return captureMode;
}
export function setCaptureMode(mode: CaptureMode): void {
  captureMode = mode;
  log('user', 'memory.mode', mode);
  saveMemCtl();
  persist();
  emit();
}

/** Edits a fact directly (user action from the Memory panel). Undoable. */
export function editFact(id: string, patch: FactMeta & { text?: string }): boolean {
  const owner = projects.find((p) => p.facts.some((f) => f.id === id));
  const prior = owner?.facts.find((f) => f.id === id);
  if (!owner || !prior) return false;
  const next: ProjectFact = { ...prior, ...cleanMeta(patch), text: patch.text?.trim() || prior.text };
  projects = projects.map((p) => (p.id === owner.id ? { ...p, facts: p.facts.map((f) => (f.id === id ? next : f)) } : p));
  undoStack = [...undoStack, { kind: 'edited' as const, projectId: owner.id, fact: prior, label: prior.text }].slice(-20);
  log('user', 'memory.edit', `${owner.name}: ${next.text}`);
  persist();
  emit();
  return true;
}

/** Deletes a fact from any project (Memory panel). Undoable. */
export function deleteFactById(id: string): boolean {
  const owner = projects.find((p) => p.facts.some((f) => f.id === id));
  const removed = owner?.facts.find((f) => f.id === id);
  if (!owner || !removed) return false;
  undoStack = [...undoStack, { kind: 'removed' as const, projectId: owner.id, fact: removed, label: removed.text }].slice(-20);
  projects = projects.map((p) => (p.id === owner.id ? { ...p, facts: p.facts.filter((f) => f.id !== id) } : p));
  log('user', 'memory.remove', `${owner.name}: ${removed.text}`);
  persist();
  emit();
  return true;
}

/** Brain-initiated write. Obeys the capture mode. */
export function captureFromBrain(text: string, reference: string | undefined, meta: FactMeta): { outcome: 'saved' | 'proposed' | 'refused' | 'failed'; text?: string } {
  if (captureMode === 'manual_only') return { outcome: 'refused' };
  if (captureMode === 'automatic') {
    const fact = rememberFact(text, reference, meta, 'jarvis_auto');
    return fact ? { outcome: 'saved', text: fact.text } : { outcome: 'failed' };
  }
  const proposal = proposeFact(text, reference, meta);
  return proposal ? { outcome: 'proposed', text: proposal.text } : { outcome: 'failed' };
}

/** Brain-initiated edit of an existing fact, found by id or text snippet. Obeys the capture mode. */
export function updateFromBrain(match: string, patch: FactMeta & { text?: string }): { outcome: 'saved' | 'proposed' | 'refused' | 'failed'; text?: string } {
  if (captureMode === 'manual_only') return { outcome: 'refused' };
  const m = match.trim().toLowerCase();
  const hit = listAllFacts().find(({ fact }) => fact.id === match || fact.text.toLowerCase().includes(m));
  if (!hit || !m) return { outcome: 'failed' };
  if (captureMode === 'automatic') {
    return editFact(hit.fact.id, patch) ? { outcome: 'saved', text: patch.text ?? hit.fact.text } : { outcome: 'failed' };
  }
  const prop = proposeFact(patch.text ?? hit.fact.text, hit.project.id, { category: patch.category ?? hit.fact.category, importance: patch.importance ?? hit.fact.importance, tags: patch.tags ?? hit.fact.tags }, hit.fact.id);
  return prop ? { outcome: 'proposed', text: prop.text } : { outcome: 'failed' };
}

export function subscribeProjects(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): string {
  return `${convos.length}:${activeConvoId ?? ''}:${convos.map((c) => c.messages.length + c.title).join('.')}|${proposals.length}:${audit.length}:${undoStack.length}|${registry.map((i) => i.id + i.status).join(',')}|${syncStatus}|${opMode}|${idleMinutes}|${autoTitle}|${activeId ?? ''}|${projects.length}|${projects.map((p) => `${p.id}:${p.facts.length}`).join(',')}`;
}

/** Re-renders on any project change; read the data through the getters above. */
export function useProjects(): { projects: Project[]; active: Project | null } {
  useSyncExternalStore(subscribeProjects, snapshot, snapshot);
  return { projects: listProjects(), active: getActiveProject() };
}

export function listRegistry(): RegistryItem[] {
  return registry;
}

/** Registry lifecycle goes to the server audit so the notification centre can show it. Never blocks. */
const reportRegistryEvent = (event: string, kind: string, name: string): void => {
  try {
    void fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'registry_event', event, kind, name }) });
  } catch { /* notification never blocks the action */
  }
};

/** New items always start as drafts; only the user approves them. */
export function draftItem(input: Omit<RegistryItem, 'id' | 'status' | 'createdAt' | 'approvedAt'>): RegistryItem {
  const item: RegistryItem = {
    ...input,
    name: input.name.trim() || `Untitled ${input.kind}`,
    description: input.description.trim(),
    id: newId(input.kind.slice(0, 3)),
    status: 'draft',
    createdAt: new Date().toISOString(),
  };
  registry = [...registry, item];
  persist();
  emit();
  reportRegistryEvent('draft_created', item.kind, item.name);
  return item;
}

export interface CatalogEntry { catalogId: string; kind: RegistryKind; name: string; /** One short English line shown in the Registry; the long instruction text stays in description. */ summary?: string; description: string; source: string; license: string; needs?: 'mcp' | 'runner' }
/** Adds base-library items. Elyon decided they start APPROVED. Items already imported (same catalogId) are skipped. Returns the new ones. */
export function importCatalog(entries: CatalogEntry[]): RegistryItem[] {
  const have = new Set(registry.map((i) => i.catalogId).filter(Boolean));
  const now = new Date().toISOString();
  const added = entries.filter((e) => !have.has(e.catalogId)).map((e): RegistryItem => ({ ...e, id: newId(e.kind.slice(0, 3)), status: 'approved', createdAt: now, approvedAt: now, catalogRev: entryHash(e) }));
  if (added.length) { registry = [...registry, ...added]; persist(); emit(); }
  return added;
}

/**
 * Adopts base-library entries for this instance: an entry matching an existing item by
 * kind+name upgrades it in place to APPROVED (same id, history kept); new entries are added
 * APPROVED. Used for the 17-agent roster Elyon approved in text on 2026-12-01. Idempotent.
 */
export function adoptCatalog(entries: CatalogEntry[]): { added: RegistryItem[]; adopted: RegistryItem[] } {
  const { adopt, add } = planAdoption(registry.map((i) => ({ kind: i.kind, name: i.name, catalogId: i.catalogId ?? null })), entries);
  const now = new Date().toISOString();
  const adopted: RegistryItem[] = [];
  for (const e of adopt) {
    const idx = registry.findIndex((i) => i.kind === e.kind && i.name.toLowerCase() === e.name.toLowerCase() && !i.catalogId);
    if (idx < 0) continue;
    const cur = registry[idx] as RegistryItem;
    const next: RegistryItem = { ...cur, catalogId: e.catalogId, summary: e.summary, description: e.description, source: e.source, license: e.license, needs: e.needs, status: 'approved', approvedAt: cur.approvedAt ?? now, catalogRev: entryHash(e) };
    registry = [...registry.slice(0, idx), next, ...registry.slice(idx + 1)];
    adopted.push(next);
    if (cur.status !== 'approved') reportRegistryEvent('approved', next.kind, next.name);
  }
  const added = add.map((e): RegistryItem => ({ ...e, id: newId(e.kind.slice(0, 3)), status: 'approved', createdAt: now, approvedAt: now, catalogRev: entryHash(e) }));
  if (added.length) {
    registry = [...registry, ...added];
    for (const a of added) reportRegistryEvent('approved', a.kind, a.name);
  }
  if (adopted.length || added.length) { persist(); emit(); }
  return { added, adopted };
}

/**
 * Seeds the default roster for any user: entries already present (by catalogId or kind+name)
 * are left exactly as they are - status included; missing ones are added as DRAFTS, because no
 * agent runs before its owner approves it. Used at boot for the base roster. Idempotent.
 */
export function seedRegistryDrafts(entries: CatalogEntry[]): { added: RegistryItem[] } {
  const have = new Set(registry.map((i) => i.catalogId).filter(Boolean));
  const haveName = new Set(registry.map((i) => `${i.kind}:${i.name.toLowerCase()}`));
  const now = new Date().toISOString();
  const added: RegistryItem[] = [];
  for (const e of entries) {
    if (have.has(e.catalogId) || haveName.has(`${e.kind}:${e.name.toLowerCase()}`)) continue;
    const item: RegistryItem = { ...e, id: newId(e.kind.slice(0, 3)), status: 'draft', createdAt: now };
    added.push(item);
    reportRegistryEvent('draft_created', item.kind, item.name);
  }
  if (added.length) {
    registry = [...registry, ...added];
    persist();
    emit();
  }
  return { added };
}

/**
 * Deletes the retired roster-era agents Elyon ordered removed on 2026-12-03. Runs once per boot;
 * idempotent. Matches kind=agent + exact retired name only - a custom agent the user made is never
 * touched. Each removal is reported to the server audit as registry_removed.
 */
export function removeRetiredAgents(): string[] {
  const gone = registry.filter((i) => isRetiredAgent(i.kind, i.name));
  if (!gone.length) return [];
  registry = registry.filter((i) => !isRetiredAgent(i.kind, i.name));
  for (const g of gone) reportRegistryEvent('removed', g.kind, g.name);
  persist();
  emit();
  return gone.map((g) => g.name);
}

/**
 * Standing directive (Elyon, 2026-12-03): the base library always updates to the latest with every
 * app update - REPLACING outdated entries, never only adding. Runs on every boot: entries whose
 * content changed are updated in place (id, status and history kept), entries that left the catalog
 * are removed, and per his 2026-12-03 relaxation a copy he edited by hand follows the sync like any
 * other (his edits were experiments). Only items created in the app (no catalogId) are never
 * touched. Every change is audited.
 */
export function syncBaseLibrary(entries: CatalogEntry[]): { updated: string[]; removed: string[] } {
  const plan = planCatalogSync(registry, entries);
  if (!plan.update.length && !plan.remove.length) return { updated: [], removed: [] };
  const updates = new Map(plan.update.map((u) => [u.id, u] as const));
  const removeIds = new Set(plan.remove.map((r) => r.id));
  registry = registry
    .filter((i) => !removeIds.has(i.id))
    .map((i) => {
      const u = updates.get(i.id);
      if (!u) return i;
      return { ...i, name: u.entry.name, summary: u.entry.summary, description: u.entry.description, source: u.entry.source, license: u.entry.license, needs: u.entry.needs, catalogRev: u.rev };
    });
  for (const u of plan.update) reportRegistryEvent('updated', u.entry.kind, u.entry.name);
  for (const r of plan.remove) reportRegistryEvent('removed', r.kind, r.name);
  persist();
  emit();
  return { updated: plan.update.map((u) => u.entry.name), removed: plan.remove.map((r) => r.name) };
}

export function setItemStatus(id: string, status: RegistryStatus): void {
  registry = registry.map((item) =>
    item.id === id
      ? { ...item, status, approvedAt: status === 'approved' ? new Date().toISOString() : item.approvedAt }
      : item,
  );
  const changed = registry.find((item) => item.id === id);
  persist();
  emit();
  if (changed && (status === 'approved' || status === 'disabled')) reportRegistryEvent(status, changed.kind, changed.name);
}

export function removeItem(id: string): void {
  const gone = registry.find((item) => item.id === id);
  registry = registry.filter((item) => item.id !== id);
  persist();
  emit();
  if (gone) reportRegistryEvent('removed', gone.kind, gone.name);
}

export function listProposals(): MemoryProposal[] {
  return proposals;
}
export function listAudit(): AuditEntry[] {
  return audit;
}
export function canUndo(): string | null {
  return undoStack.length ? undoStack[undoStack.length - 1].label : null;
}

/** JARVIS never writes memory directly: it proposes, and the user approves. */
export function proposeFact(text: string, reference?: string, meta: FactMeta = {}, updateId?: string): MemoryProposal | null {
  const target = reference ? findProject(reference) : chatProject();
  const trimmed = text.trim();
  if (!target || !trimmed) return null;
  const proposal: MemoryProposal = {
    id: newId('prop'),
    projectId: target.id,
    projectName: target.name,
    text: trimmed,
    at: new Date().toISOString(),
    ...cleanMeta(meta),
    ...(updateId ? { updateId } : {}),
  };
  proposals = [...proposals, proposal];
  log('jarvis', 'memory.propose', `${target.name}: ${trimmed}`);
  persist();
  emit();
  return proposal;
}

export function approveProposal(id: string): boolean {
  const proposal = proposals.find((item) => item.id === id);
  if (!proposal) return false;
  proposals = proposals.filter((item) => item.id !== id);
  const target = projects.find((project) => project.id === proposal.projectId);
  if (!target) {
    log('user', 'memory.approve.failed', `project gone: ${proposal.text}`);
    persist();
    emit();
    reportResult('Memory NOT recorded: the project no longer exists.', false);
    return false;
  }
  if (proposal.updateId) {
    const prior = target.facts.find((f) => f.id === proposal.updateId);
    if (prior) {
      const next: ProjectFact = { ...prior, text: proposal.text, ...cleanMeta(proposal) };
      projects = projects.map((project) =>
        project.id === target.id ? { ...project, facts: project.facts.map((f) => (f.id === prior.id ? next : f)) } : project,
      );
      undoStack = [...undoStack, { kind: 'edited' as const, projectId: target.id, fact: prior, label: prior.text }].slice(-20);
      log('user', 'memory.approve.update', `${target.name}: ${next.text}`);
      persist();
      emit();
      noteProjectEvent(target.id, `Memory updated by the user's approval: ${next.text.slice(0, 120)}`);
      reportResult(`Memory updated in ${target.name}: ${next.text.slice(0, 80)}`);
      return true;
    }
  }
  const fact: ProjectFact = { id: newId('fact'), text: proposal.text, at: new Date().toISOString(), ...cleanMeta(proposal), source: 'jarvis_approved' };
  projects = projects.map((project) =>
    project.id === target.id ? { ...project, facts: [...project.facts, fact] } : project,
  );
  undoStack = [...undoStack, { kind: 'added' as const, projectId: target.id, fact, label: fact.text }].slice(-20);
  log('user', 'memory.approve', `${target.name}: ${fact.text}`);
  persist();
  emit();
  noteProjectEvent(target.id, `Memory recorded by the user's approval: ${fact.text.slice(0, 120)}`);
  reportResult(`Memory recorded in ${target.name}: ${fact.text.slice(0, 80)}`);
  return true;
}

export function rejectProposal(id: string): void {
  const proposal = proposals.find((item) => item.id === id);
  if (!proposal) return;
  proposals = proposals.filter((item) => item.id !== id);
  log('user', 'memory.reject', `${proposal.projectName}: ${proposal.text}`);
  persist();
  emit();
  reportResult('Memory proposal rejected. Nothing was recorded.');
}

export function undoLast(): boolean {
  const step = undoStack[undoStack.length - 1];
  if (!step) return false;
  undoStack = undoStack.slice(0, -1);
  if (step.kind === 'project_deleted' || step.kind === 'project_edited') {
    projects = step.kind === 'project_deleted' ? [...projects, step.project] : projects.map((p) => (p.id === step.projectId ? step.project : p));
    if (step.kind === 'project_deleted' && step.wasActive) activeId = step.projectId;
    log('user', 'project.undo', step.label);
    persist();
    emit();
    return true;
  }
  const fs = step as Extract<UndoStep, { fact: ProjectFact }>;
  projects = projects.map((project) => {
    if (project.id !== fs.projectId) return project;
    if (fs.kind === 'edited') return { ...project, facts: project.facts.map((fact) => (fact.id === fs.fact.id ? fs.fact : fact)) };
    return fs.kind === 'added'
      ? { ...project, facts: project.facts.filter((fact) => fact.id !== fs.fact.id) }
      : { ...project, facts: [...project.facts, fs.fact] };
  });
  log('user', 'memory.undo', `${fs.kind === 'added' ? 'removed' : fs.kind === 'edited' ? 'reverted edit' : 'restored'}: ${fs.label}`);
  persist();
  emit();
  return true;
}

export function listConversations(): Conversation[] {
  return convos;
}
export function activeConversation(): Conversation | null {
  return convos.find((c) => c.id === activeConvoId) ?? null;
}

/** A new chat belongs to the active project unless `projectId` says otherwise (null = a general chat). */
export function newConversation(projectId?: string | null): Conversation {
  const pid = projectId === undefined ? (getActiveProject()?.id ?? null) : projectId;
  const convo: Conversation = { id: newId('chat'), title: 'New conversation', updatedAt: new Date().toISOString(), messages: [], projectId: pid };
  convos = [convo, ...convos].slice(0, 40);
  activeConvoId = convo.id;
  persist();
  emit();
  return convo;
}

export function switchConversation(id: string): void {
  const target = convos.find((c) => c.id === id);
  if (!target) return;
  activeConvoId = id;
  if (typeof target.projectId === 'string' && projects.some((p) => p.id === target.projectId)) activeId = target.projectId;
  persist();
  emit();
}

export function deleteConversation(id: string): void {
  convos = convos.filter((c) => c.id !== id);
  if (activeConvoId === id) activeConvoId = convos[0]?.id ?? null;
  persist();
  emit();
}

export function appendMessage(role: ConvoMessage['role'], text: string, route?: string, honesty?: ConvoMessage['honesty'], steps?: ConvoMessage['steps'], traceId?: string): void {
  const clean = text.trim().slice(0, text.includes('<<<PAGE TEXT') ? 7500 : 2000);
  if (!clean) return;
  let convo = activeConversation();
  if (!convo) convo = newConversation();
  const id = convo.id;
  const at = new Date().toISOString();
  convos = convos.map((c) =>
    c.id === id
      ? {
          ...c,
          title: c.messages.length === 0 && role === 'user' ? clean.slice(0, 40) : c.title,
          updatedAt: at,
          messages: [...c.messages, { role, text: clean, at, ...(route ? { route } : {}), ...(honesty && (honesty.source || honesty.flags.length || honesty.question) ? { honesty } : {}), ...(steps && steps.length ? { steps } : {}), ...(traceId ? { traceId } : {}) }].slice(-100),
        }
      : c,
  );
  persist();
  emit();
}

/** The last turns of the active conversation, in the chat API's turn format. */
export function recentTurns(limit = 12): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const convo = activeConversation();
  if (!convo) return [];
  const tail = convo.messages.slice(-limit);
  // A page JARVIS already read must stay available to follow-up questions, even after more than `limit` messages.
  const page = [...convo.messages].reverse().find((m) => m.role === 'user' && m.text.includes('<<<PAGE TEXT'));
  const withPage = page && !tail.includes(page) ? [page, ...tail] : tail;
  return withPage.map((m) => ({
    role: m.role === 'user' ? ('user' as const) : ('model' as const),
    parts: [{ text: m.text }],
  }));
}

/** True when this page was already read in the active conversation (same address, ignoring a trailing slash). */
export function pageAlreadyRead(url: string): boolean {
  const norm = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase();
  const want = norm(url);
  const re = new RegExp(`reading ${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?[. ,]`);
  return (activeConversation()?.messages ?? []).some((m) => m.role === 'user' && m.text.includes('<<<PAGE TEXT') && re.test(m.text.toLowerCase()));
}

/** Sets a conversation title (model-generated or user-renamed). */
export function renameConversation(id: string, title: string): void {
  const clean = title.trim().slice(0, 48);
  if (!clean) return;
  convos = convos.map((c) => (c.id === id ? { ...c, title: clean, titled: true } : c));
  persist();
  emit();
}

const normText = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A learned project fact: same approval path as any proposal, but never a duplicate of what the project already holds or waits on. */
export function proposeLearned(text: string, projectId: string): MemoryProposal | null {
  const t = findProject(projectId);
  const n = normText(text);
  if (!t || !n) return null;
  const known = [...t.facts.map((f) => f.text), ...proposals.filter((p) => p.projectId === t.id).map((p) => p.text)].map(normText);
  if (known.some((k) => k === n || k.includes(n) || n.includes(k))) return null;
  if (proposals.filter((p) => p.projectId === t.id).length >= 10) return null;
  return proposeFact(text, t.id);
}
/** Removes a waiting proposal without recording or rejecting it (used by MOVE). Returns it so the caller can restore it if the move fails. */
export function takeProposal(id: string): MemoryProposal | null {
  const p = proposals.find((x) => x.id === id);
  if (!p) return null;
  proposals = proposals.filter((x) => x.id !== id);
  log('user', 'memory.move', `${p.projectName}: ${p.text}`);
  persist();
  emit();
  return p;
}
export function restoreProposal(p: MemoryProposal): void {
  if (proposals.some((x) => x.id === p.id)) return;
  proposals = [...proposals, p];
  persist();
  emit();
}
