/**
 * Quick-run launcher: one tap/slash command to run an APPROVED skill or agent.
 * Skills are instruction text added to the user's own message. Agents run through
 * the gateway (policy, DLP, budget, approval). Nothing runs by itself.
 */
import { useSyncExternalStore } from 'react';
import { executeCommand } from './jarvis';
import { logTerminal } from './store';
import { authHeaders, type RegistryItem } from './projects';

const USE_KEY = 'jarvis.launcher.use.v1';
const usage = (): Record<string, number> => { try { return JSON.parse(window.localStorage.getItem(USE_KEY) ?? '{}'); } catch { return {}; } };
const bump = (id: string) => { const u = usage(); u[id] = (u[id] ?? 0) + 1; try { window.localStorage.setItem(USE_KEY, JSON.stringify(u)); } catch { /* ignore */ } };
export const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
export const mostUsed = (items: RegistryItem[], n = 6) => { const u = usage(); return [...items].sort((a, b) => (u[b.id] ?? 0) - (u[a.id] ?? 0)).slice(0, n); };

export interface PendingRun { item: RegistryItem; text: string; approvalId: string; fingerprint: string; estUsd?: number; provider?: string; model?: string; reason?: string }
let pending: PendingRun | null = null;
const subs = new Set<() => void>();
const set = (p: PendingRun | null) => { pending = p; subs.forEach((f) => f()); };
export function usePendingRun(): PendingRun | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => pending);
}

async function post(body: Record<string, unknown>): Promise<Record<string, any>> {
  const r = await fetch('/api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ status: 'failed', reason: 'bad reply' }));
}

async function agentCall(item: RegistryItem, text: string, approvalId?: string): Promise<void> {
  const j = await post({ action: 'agent_run', agentId: item.id, prompt: text, sensitivity: 'internal', approvalId });
  if (j.status === 'ok') { set(null); logTerminal(`[${item.name}${j.mock ? ' . MOCK' : ''}] ${String(j.text ?? '').slice(0, 1500)}`, 'jarvis'); return; }
  if (j.status === 'approval_required') {
    set({ item, text, approvalId: j.approvalId, fingerprint: j.fingerprint, estUsd: j.estUsd, provider: j.provider, model: j.model, reason: j.reason });
    logTerminal(`APPROVAL NEEDED: agent "${item.name}" wants to send your text to ${String(j.provider ?? 'a provider')}. Approve or reject in the card.`, 'warn');
    return;
  }
  set(null);
  logTerminal(`AGENT "${item.name}" DID NOT RUN: ${String(j.reason ?? j.error ?? j.status)}`, 'warn');
}

export async function runItem(item: RegistryItem, text: string): Promise<void> {
  if (item.status !== 'approved') { logTerminal(`"${item.name}" is still a DRAFT. Approve it in AGENTS & SKILLS first.`, 'warn'); return; }
  if (item.needs) { logTerminal(`"${item.name}" needs ${item.needs === 'mcp' ? 'an MCP client' : 'an agent runner'} in the gateway. That piece does not exist yet, so it cannot run. Nothing was sent.`, 'warn'); return; }
  const t = text.trim();
  bump(item.id);
  if (item.kind === 'skill') {
    logTerminal(`> /${slug(item.name)} ${t}`, 'info');
    executeCommand(`[Skill "${item.name}": ${item.description || 'no description'}]\n\n${t || 'Run this skill.'}`);
    return;
  }
  logTerminal(`> /${slug(item.name)} ${t}`, 'info');
  if (!t) { logTerminal('Type what the agent should do after the name.', 'warn'); return; }
  try { await agentCall(item, t); } catch { logTerminal('Gateway unreachable.', 'warn'); }
}

export async function decideRun(approve: boolean): Promise<void> {
  const p = pending;
  if (!p) return;
  const j = await post({ action: 'decide', approvalId: p.approvalId, fingerprint: p.fingerprint, approve });
  if (!approve || !j.ok) { set(null); logTerminal(approve ? `Approval failed: ${String(j.error ?? '')}` : `You rejected "${p.item.name}". Nothing was sent.`, 'info'); return; }
  await agentCall(p.item, p.text, p.approvalId);
}
