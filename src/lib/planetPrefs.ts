import { useSyncExternalStore } from 'react';

/** Which planets the user chose to show on the cosmos. Saved per browser, never on the server. */
const KEY = 'jarvis.cosmos.planets.hidden';
let hidden = new Set<string>(((): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } })());
// A stable snapshot: useSyncExternalStore compares by identity, so a fresh array every read loops forever.
let snap: string[] = [...hidden];
const subs = new Set<() => void>();

export const hiddenPlanets = (): string[] => snap;
export const subscribePlanetPrefs = (fn: () => void): (() => void) => { subs.add(fn); return () => subs.delete(fn); };

export function setPlanetHidden(id: string, hide: boolean): void {
  const next = new Set(hidden);
  if (hide) next.add(id); else next.delete(id);
  hidden = next;
  snap = [...next];
  try { localStorage.setItem(KEY, JSON.stringify(snap)); } catch { /* private mode */ }
  for (const fn of subs) fn();
}

export function useHiddenPlanets(): string[] {
  return useSyncExternalStore(subscribePlanetPrefs, hiddenPlanets, () => []);
}
