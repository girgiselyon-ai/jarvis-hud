import { useSyncExternalStore } from 'react';

/**
 * Stage A of "the cosmos is JARVIS": the planets are the main surface and the destination nav,
 * the quick bar and the status strip fold into them. Nothing is deleted - CLASSIC puts them back,
 * and the header rail (kill switch, health, brain, notify, directive) stays visible either way.
 */
const KEY = 'jarvis.cosmos.only';
let on = ((): boolean => { try { return localStorage.getItem(KEY) !== 'classic'; } catch { return true; } })();
const subs = new Set<() => void>();

export const isCosmosOnly = (): boolean => on;
export const subscribeCosmosOnly = (fn: () => void): (() => void) => { subs.add(fn); return () => subs.delete(fn); };

export function setCosmosOnly(next: boolean): void {
  on = next;
  try { localStorage.setItem(KEY, next ? 'cosmos' : 'classic'); } catch { /* private mode */ }
  for (const fn of subs) fn();
}

export function useCosmosOnly(): boolean {
  return useSyncExternalStore(subscribeCosmosOnly, isCosmosOnly, () => true);
}
