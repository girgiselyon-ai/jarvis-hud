import { useSyncExternalStore } from 'react';

/**
 * Which cosmos panels are open. Shared by the panel menu in the top bar and by the panels
 * themselves, so the menu and the field can never disagree about what is showing.
 * One panel at a time: opening a box hides the others, because a second one would sit on
 * top of the first and on the cosmos behind it. Saved per browser, never on the server.
 */
export type BoxState = 'open' | 'collapsed' | 'hidden';
type Store = Record<string, BoxState>;

const KEY = 'jarvis.cosmos.boxes';
const read = (): Store => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Store; } catch { return {}; }
};

let state: Store = read();
const subs = new Set<() => void>();
const emit = (): void => {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
  for (const fn of subs) fn();
};

export const boxesSnapshot = (): Store => state;
export const subscribeBoxes = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export const useBoxes = (): Store => useSyncExternalStore(subscribeBoxes, boxesSnapshot, boxesSnapshot);
// A fresh load is the cosmos alone: a panel only appears when it is picked from the menu.
export const boxOf = (id: string, s: Store = state): BoxState => s[id] ?? 'hidden';

export function setBox(id: string, v: BoxState): void {
  state = { ...state, [id]: v };
  emit();
}

/** Open one box and hide every other, so the field never carries two panels at once. */
export function openOnly(id: string, ids: string[]): void {
  const next: Store = {};
  for (const x of ids) next[x] = x === id ? 'open' : 'hidden';
  state = next;
  emit();
}

export function hideAll(ids: string[]): void {
  const next: Store = {};
  for (const x of ids) next[x] = 'hidden';
  state = next;
  emit();
}
