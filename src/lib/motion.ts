import { useSyncExternalStore } from 'react';

/**
 * Motion is his to set. It defaults to what the system asks for, and it is always overridable from
 * inside the app, so a Windows "animation effects off" setting can never leave him with a dead screen
 * he cannot see the reason for.
 *
 *   full    - everything moves
 *   reduced - the motion is damped, not removed: the rings turn slowly, the star breathes gently,
 *             the pulses still land. State changes stay readable.
 *   off     - no animation; the lit static state only.
 *
 * The value is written to <html data-motion="..."> so the stylesheet can key off it instead of the
 * media query, which no in-app control can ever override.
 */
export type MotionMode = 'full' | 'reduced' | 'off';

const KEY = 'jarvis.motion';
const MODES: MotionMode[] = ['full', 'reduced', 'off'];

function systemDefault(): MotionMode {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
  } catch {
    return 'full';
  }
}

let mode: MotionMode = (() => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'full' || saved === 'reduced' || saved === 'off') return saved;
  } catch {
    /* private mode */
  }
  return systemDefault();
})();

const subs = new Set<() => void>();
const watchers = new Set<() => void>();

/** Called on every change, for code outside React that has to react (the canvas frame loop). */
export function onMotionChange(fn: () => void): () => void {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

function apply(): void {
  try {
    document.documentElement.setAttribute('data-motion', mode);
  } catch {
    /* no document */
  }
}
apply();

export const motionMode = (): MotionMode => mode;
export const motionOff = (): boolean => mode === 'off';

export function setMotionMode(next: MotionMode): void {
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private mode */
  }
  apply();
  subs.forEach((f) => f());
  watchers.forEach((f) => f());
}

export function nextMotionMode(): MotionMode {
  const i = MODES.indexOf(mode);
  return MODES[(i + 1) % MODES.length];
}

export function useMotionMode(): MotionMode {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    motionMode,
    () => 'full' as MotionMode,
  );
}
