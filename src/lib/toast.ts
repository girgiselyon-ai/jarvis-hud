import { useSyncExternalStore } from 'react';

export interface ResultNote { id: number; text: string; ok: boolean; at: number }
let notes: ResultNote[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const TTL = 8000;

/** A visible, code-written result line for anything that just completed (or failed). Never written by the model. */
export function reportResult(text: string, ok = true): void {
  const n = { id: ++seq, text, ok, at: Date.now() };
  notes = [...notes, n].slice(-4);
  emit();
  setTimeout(() => dismissResult(n.id), ok ? TTL : TTL * 2);
}
export function dismissResult(id: number): void {
  if (!notes.some((n) => n.id === id)) return;
  notes = notes.filter((n) => n.id !== id);
  emit();
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const snap = () => notes;
export function useResults(): ResultNote[] { return useSyncExternalStore(subscribe, snap); }
export function listResults(): ResultNote[] { return notes; }
export function clearResultsForTest(): void { notes = []; emit(); }
