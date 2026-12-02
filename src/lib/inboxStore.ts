import { useSyncExternalStore } from 'react';

/** Server approvals (Drive, device, Google, wiki, PR, spend, registry...) as the bell loaded them. The home WAITING FOR YOU box shows the same list. */
export interface InboxItem { id: string; type: string; title: string; detail: string; at: string; hash?: string; where: string; endpoint?: string; body?: Record<string, unknown>; text?: string }
export const INBOX_LABEL: Record<string, string> = {
  device: 'DEVICE', drive: 'DRIVE', pull_request: 'PULL REQUEST', core_memory: 'CORE MEMORY',
  wiki: 'WIKI', restore: 'RESTORE', spend: 'SPEND', registry: 'REGISTRY', agent_run: 'AGENT RUN', gworkspace: 'GOOGLE', media: 'MEDIA', usage: 'USAGE',
};
let items: InboxItem[] = [];
const subs = new Set<() => void>();
export function publishInbox(next: InboxItem[]): void {
  const same = next.length === items.length && next.every((n, i) => n.id === items[i].id);
  items = next;
  if (!same) subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useInboxItems = (): InboxItem[] => useSyncExternalStore(subscribe, () => items);
/** The bell owns the decision logic (Google results, follow-ups). The home box asks it to decide. */
export function requestDecision(id: string, approve: boolean): void {
  window.dispatchEvent(new CustomEvent('jarvis:inbox-decide', { detail: { id, approve } }));
}
