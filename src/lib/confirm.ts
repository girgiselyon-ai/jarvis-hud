// A confirmation the model cannot forge. Idea inspired by Mark-LVII core/confirm.py (CC BY-NC 4.0), see NOTICE.md.
// The token is made here in the interface code. A tool call can only ASK; only a human press on CONFIRM runs the action.
import { useSyncExternalStore } from 'react';

export interface Pending {
  title: string;
  detail: string;
  at: number;
}
interface Slot extends Pending {
  token: string;
  /** Sync for a local action, async when the deletion also has to reach the server. */
  run: () => string | Promise<string>;
}
const TIMEOUT_MS = 90_000;
let slot: Slot | null = null;
let view: Pending | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
const emit = () => {
  view = slot ? { title: slot.title, detail: slot.detail, at: slot.at } : null;
  subs.forEach((f) => f());
};

export function pendingTitle(): string | null {
  return slot ? slot.title : null;
}

/** Park an irreversible action. Returns at once, with a sentence the model can say. Nothing runs until a person confirms. */
export function requestConfirm(title: string, detail: string, run: () => string | Promise<string>): { parked: boolean; say: string } {
  if (slot) return { parked: false, say: `There is already a confirmation waiting on screen ("${slot.title}"). Ask the user to answer it first.` };
  slot = { title, detail, run, at: Date.now(), token: crypto.randomUUID() };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    slot = null;
    emit();
  }, TIMEOUT_MS);
  emit();
  return { parked: true, say: `Waiting for the user to press CONFIRM on screen for: ${title}. It has NOT been done yet.` };
}

export function resolveConfirm(approve: boolean): string | Promise<string> {
  const s = slot;
  if (!s) return 'nothing is waiting';
  slot = null;
  if (timer) clearTimeout(timer);
  emit();
  return approve ? s.run() : 'cancelled';
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const usePending = (): Pending | null => useSyncExternalStore(subscribe, () => view, () => null);
