/**
 * The cosmos is JARVIS. The planets are the surface and the drawer is the way around; the old
 * destination nav and the quick bar are gone, and CLASSIC with them.
 *
 * A browser that still carries the old 'classic' flag is moved back to the cosmos on load, so nobody
 * is left on a screen the product no longer has. The exports stay so the rest of the app can ask
 * "am I in the cosmos?" without caring that the answer is now always yes.
 */
const KEY = 'jarvis.cosmos.only';
try {
  if (localStorage.getItem(KEY) === 'classic') localStorage.setItem(KEY, 'cosmos');
} catch {
  /* private mode */
}

export const isCosmosOnly = (): boolean => true;
export const subscribeCosmosOnly = (fn: () => void): (() => void) => { void fn; return () => {}; };
export function setCosmosOnly(next: boolean): void { void next; }
export function useCosmosOnly(): boolean { return true; }
