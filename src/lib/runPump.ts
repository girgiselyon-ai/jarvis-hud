/**
 * Shared run pump: drives a run's steps in the background by calling run_step until the run
 * leaves "running". Used by the RUNS panel and by chat-started runs (start_build), so a run
 * the chat begins actually progresses instead of waiting for a manual RESUME. The server holds
 * a per-step lock (lockUntil), so a panel pump and a chat pump for the same run never double-step;
 * this module's own set only prevents a second pump inside this browser tab.
 */
import { authHeaders } from './projects';

const pumping = new Set<string>();

export interface PumpHooks {
  /** Every step result that carried a run snapshot. */
  onUpdate?: (run: any) => void;
  /** Called with the wait note before a shared-brain wait, and with '' after it. */
  onWait?: (note: string) => void;
}

export async function pumpRun(id: string, hooks: PumpHooks = {}): Promise<void> {
  if (pumping.has(id)) return;
  pumping.add(id);
  try {
    for (let i = 0; i < 40; i++) {
      const r = await fetch('/api/companion', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ action: 'run_step', id }) });
      const j: any = await r.json();
      if (j?.run) hooks.onUpdate?.(j.run);
      if (j?.retryAfter) {
        hooks.onWait?.(`${j.note ?? 'Waiting for the shared free brain'}. Waiting ${j.retryAfter}s, then continuing.`);
        await new Promise((res) => setTimeout(res, Number(j.retryAfter) * 1000));
        hooks.onWait?.('');
      } else if (j?.run && j.run.status !== 'running') break;
      else await new Promise((res) => setTimeout(res, 1500));
    }
  } catch {
    /* the last known state stays on screen; the run can be resumed */
  } finally {
    pumping.delete(id);
  }
}
