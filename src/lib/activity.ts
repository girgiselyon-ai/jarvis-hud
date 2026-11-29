import { useSyncExternalStore } from 'react';

export type StepStatus = 'done' | 'active' | 'warn';
export interface Step {
  id: number;
  at: string;
  label: string;
  detail: string;
  status: StepStatus;
}
export interface ActivityState {
  thinking: boolean;
  query: string;
  steps: Step[];
  lastRunAt: string | null;
}

let state: ActivityState = { thinking: false, query: '', steps: [], lastRunAt: null };
const listeners = new Set<() => void>();
let seq = 0;
const set = (patch: Partial<ActivityState>): void => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const getActivity = (): ActivityState => state;
export function useActivity(): ActivityState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getActivity,
    getActivity,
  );
}
/** A new request starts a fresh trace; the previous one is replaced. */
export function beginRun(query: string): void {
  set({ thinking: true, query: query.slice(0, 80), steps: [] });
}
export function addStep(label: string, detail: string, status: StepStatus = 'done'): void {
  const step: Step = { id: ++seq, at: new Date().toTimeString().slice(0, 8), label, detail: detail.slice(0, 120), status };
  set({ steps: [...state.steps, step].slice(-14) });
}
export function endRun(): void {
  set({ thinking: false, lastRunAt: new Date().toISOString() });
}
