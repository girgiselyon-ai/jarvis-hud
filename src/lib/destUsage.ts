import { useSyncExternalStore } from 'react';
import type { DestUsage } from './destinations';

/**
 * What this person actually reaches for, kept on this device only.
 *
 * One instance, one user, and the count never leaves the browser: it is not sent to the server, not
 * synced, and not shared between people. A brand-new person therefore starts on the registry's own
 * default order, and the list reshapes itself from their use, not from anyone else's.
 */
const KEY = 'jarvis.dest.usage.v1';
/** Enough history to order a screen, small enough to stay a few hundred bytes. */
const MAX_KEYS = 200;

function read(): DestUsage {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DestUsage;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: DestUsage = {};
    for (const [id, v] of Object.entries(parsed)) {
      const n = Number((v as { n?: unknown })?.n);
      const at = Number((v as { at?: unknown })?.at);
      if (Number.isFinite(n) && Number.isFinite(at) && n > 0) out[id] = { n, at };
    }
    return out;
  } catch {
    return {};
  }
}

let usage: DestUsage = read();
const subs = new Set<() => void>();

function save(): void {
  try {
    const entries = Object.entries(usage).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_KEYS);
    usage = Object.fromEntries(entries);
    localStorage.setItem(KEY, JSON.stringify(usage));
  } catch {
    /* storage blocked: the default order simply stays */
  }
}

/** Called when a destination is actually opened. Nothing else counts as use. */
export function noteDestOpen(id: string): void {
  if (!id) return;
  const prev = usage[id];
  usage = { ...usage, [id]: { n: (prev?.n ?? 0) + 1, at: Date.now() } };
  save();
  subs.forEach((f) => f());
}

export const readDestUsage = (): DestUsage => usage;

export function useDestUsage(): DestUsage {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    readDestUsage,
    () => ({}) as DestUsage,
  );
}
