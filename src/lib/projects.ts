/**
 * Projects: JARVIS keeps one folder per project instead of fixed sections.
 * Everything starts empty and lives in this browser until a storage layer is
 * added; nothing about the user is seeded here.
 */
import { useSyncExternalStore } from 'react';

export interface ProjectFact {
  id: string;
  text: string;
  at: string;
}

export interface Project {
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
}
export interface AuditEntry {
  id: string;
  at: string;
  actor: 'user' | 'jarvis';
  action: string;
  detail: string;
}
interface UndoStep {
  kind: 'added' | 'removed';
  projectId: string;
  fact: ProjectFact;
  label: string;
}
const MEM_KEY = 'jarvis.memctl.v1';
let proposals: MemoryProposal[] = [];
let audit: AuditEntry[] = [];
let undoStack: UndoStep[] = [];

export interface ConvoMessage {
  role: 'user' | 'jarvis';
  text: string;
  at: string;
}
export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ConvoMessage[];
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
    const j = (await r.json()) as { csrf: string };
    window.sessionStorage.setItem(CSRF_KEY, j.csrf);
    return 'ok';
  } catch {
    return 'error';
  }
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
      body: JSON.stringify({ data: { projects, activeId, registry, proposals, audit, convos, activeConvoId } }),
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
    const j = (await r.json()) as { data: { projects?: Project[]; activeId?: string | null; registry?: RegistryItem[]; proposals?: MemoryProposal[]; audit?: AuditEntry[]; convos?: Conversation[]; activeConvoId?: string | null } | null };
    const remote = j.data;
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
    window.localStorage.setItem(MEM_KEY, JSON.stringify({ proposals, audit, convos, activeConvoId }));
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
      const pc = parsedMc as { convos?: Conversation[]; activeConvoId?: string | null };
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

export function createProject(name: string, note = ''): Project {
  const trimmed = name.trim();
  const project: Project = {
    id: newId('prj'),
    name: trimmed || 'Untitled project',
    note: note.trim(),
    createdAt: new Date().toISOString(),
    facts: [],
  };
  projects = [...projects, project];
  activeId = project.id;
  persist();
  emit();
  return project;
}

/** Finds a project by id or by name (case-insensitive). */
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

export function switchProject(reference: string): Project | null {
  const project = findProject(reference);
  if (!project) return null;
  activeId = project.id;
  persist();
  emit();
  return project;
}

export function rememberFact(text: string, reference?: string): ProjectFact | null {
  const target = reference ? findProject(reference) : getActiveProject();
  const trimmed = text.trim();
  if (!target || !trimmed) return null;
  const fact: ProjectFact = { id: newId('fact'), text: trimmed, at: new Date().toISOString() };
  projects = projects.map((project) =>
    project.id === target.id ? { ...project, facts: [...project.facts, fact] } : project,
  );
  undoStack = [...undoStack, { kind: 'added' as const, projectId: target.id, fact, label: fact.text }].slice(-20);
  log('user', 'memory.add', `${target.name}: ${fact.text}`);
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
  projects = projects.filter((item) => item.id !== project.id);
  if (activeId === project.id) activeId = projects[0]?.id ?? null;
  persist();
  emit();
  return true;
}

/** What the brain is told about the current project on every turn. */
export function projectContext(): { name: string; note: string; facts: string[] } | null {
  const project = getActiveProject();
  if (!project) return null;
  return { name: project.name, note: project.note, facts: project.facts.map((fact) => fact.text) };
}

export function subscribeProjects(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): string {
  return `${convos.length}:${activeConvoId ?? ''}:${convos.map((c) => c.messages.length).join('.')}|${proposals.length}:${audit.length}:${undoStack.length}|${registry.map((i) => i.id + i.status).join(',')}|${syncStatus}|${activeId ?? ''}|${projects.length}|${projects.map((p) => `${p.id}:${p.facts.length}`).join(',')}`;
}

/** Re-renders on any project change; read the data through the getters above. */
export function useProjects(): { projects: Project[]; active: Project | null } {
  useSyncExternalStore(subscribeProjects, snapshot, snapshot);
  return { projects: listProjects(), active: getActiveProject() };
}

export function listRegistry(): RegistryItem[] {
  return registry;
}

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
  return item;
}

export function setItemStatus(id: string, status: RegistryStatus): void {
  registry = registry.map((item) =>
    item.id === id
      ? { ...item, status, approvedAt: status === 'approved' ? new Date().toISOString() : item.approvedAt }
      : item,
  );
  persist();
  emit();
}

export function removeItem(id: string): void {
  registry = registry.filter((item) => item.id !== id);
  persist();
  emit();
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
export function proposeFact(text: string, reference?: string): MemoryProposal | null {
  const target = reference ? findProject(reference) : getActiveProject();
  const trimmed = text.trim();
  if (!target || !trimmed) return null;
  const proposal: MemoryProposal = {
    id: newId('prop'),
    projectId: target.id,
    projectName: target.name,
    text: trimmed,
    at: new Date().toISOString(),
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
    return false;
  }
  const fact: ProjectFact = { id: newId('fact'), text: proposal.text, at: new Date().toISOString() };
  projects = projects.map((project) =>
    project.id === target.id ? { ...project, facts: [...project.facts, fact] } : project,
  );
  undoStack = [...undoStack, { kind: 'added' as const, projectId: target.id, fact, label: fact.text }].slice(-20);
  log('user', 'memory.approve', `${target.name}: ${fact.text}`);
  persist();
  emit();
  return true;
}

export function rejectProposal(id: string): void {
  const proposal = proposals.find((item) => item.id === id);
  if (!proposal) return;
  proposals = proposals.filter((item) => item.id !== id);
  log('user', 'memory.reject', `${proposal.projectName}: ${proposal.text}`);
  persist();
  emit();
}

export function undoLast(): boolean {
  const step = undoStack[undoStack.length - 1];
  if (!step) return false;
  undoStack = undoStack.slice(0, -1);
  projects = projects.map((project) => {
    if (project.id !== step.projectId) return project;
    return step.kind === 'added'
      ? { ...project, facts: project.facts.filter((fact) => fact.id !== step.fact.id) }
      : { ...project, facts: [...project.facts, step.fact] };
  });
  log('user', 'memory.undo', `${step.kind === 'added' ? 'removed' : 'restored'}: ${step.label}`);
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

export function newConversation(): Conversation {
  const convo: Conversation = { id: newId('chat'), title: 'New conversation', updatedAt: new Date().toISOString(), messages: [] };
  convos = [convo, ...convos].slice(0, 40);
  activeConvoId = convo.id;
  persist();
  emit();
  return convo;
}

export function switchConversation(id: string): void {
  if (!convos.some((c) => c.id === id)) return;
  activeConvoId = id;
  persist();
  emit();
}

export function deleteConversation(id: string): void {
  convos = convos.filter((c) => c.id !== id);
  if (activeConvoId === id) activeConvoId = convos[0]?.id ?? null;
  persist();
  emit();
}

export function appendMessage(role: ConvoMessage['role'], text: string): void {
  const clean = text.trim().slice(0, 2000);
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
          messages: [...c.messages, { role, text: clean, at }].slice(-100),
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
  return convo.messages.slice(-limit).map((m) => ({
    role: m.role === 'user' ? ('user' as const) : ('model' as const),
    parts: [{ text: m.text }],
  }));
}
