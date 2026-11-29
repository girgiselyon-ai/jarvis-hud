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
const KEY_STORE = 'jarvis.passcode.v1';

export function storedPasscode(): string {
  try {
    return window.localStorage.getItem(KEY_STORE) ?? '';
  } catch {
    return '';
  }
}

export function clearPasscode(): void {
  try {
    window.localStorage.removeItem(KEY_STORE);
  } catch {
    /* ignore */
  }
}

export function hasPasscode(): boolean {
  try {
    return !!window.localStorage.getItem(KEY_STORE);
  } catch {
    return false;
  }
}

/** Saves the memory passcode on this device and pulls shared memory. */
export async function setPasscode(code: string): Promise<boolean> {
  try {
    window.localStorage.setItem(KEY_STORE, code.trim());
  } catch {
    return false;
  }
  remoteAvailable = true;
  await syncProjects();
  return remoteAvailable;
}

export function authHeaders(): Record<string, string> {
  try {
    return { 'x-jarvis-key': window.localStorage.getItem(KEY_STORE) ?? '' };
  } catch {
    return {};
  }
}

function pushRemote(): void {
  if (!remoteAvailable) return;
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    fetch('/api/memory', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ data: { projects, activeId, registry } }),
    })
      .then((r) => {
        if (r.status === 503 || r.status === 401) remoteAvailable = false;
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
    const j = (await r.json()) as { data: { projects?: Project[]; activeId?: string | null; registry?: RegistryItem[] } | null };
    const remote = j.data;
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

function persist(): void {
  pushRemote();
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
  persist();
  emit();
  return fact;
}

export function forgetFact(factId: string): boolean {
  const target = getActiveProject();
  if (!target) return false;
  const before = target.facts.length;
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
  return `${registry.map((i) => i.id + i.status).join(',')}|${syncStatus}|${activeId ?? ''}|${projects.length}|${projects.map((p) => `${p.id}:${p.facts.length}`).join(',')}`;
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
