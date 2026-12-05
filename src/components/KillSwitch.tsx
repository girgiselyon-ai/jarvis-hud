import { useCallback, useEffect, useState } from 'react';
import { authHeaders } from '../lib/projects';
import { logTerminal, setHudState } from '../lib/store';

/**
 * Owner kill switch in the header: cuts JARVIS off from every provider at the
 * gateway (server-enforced in api/_lib/brain.ts + gateway.ts — while active,
 * no chat turn, voice turn, companion command or agent call reaches a
 * provider; the caller gets an honest "kill switch active" answer instead).
 * While cut the whole HUD goes red (body.jarvis-killed) and the button becomes
 * a green CONNECT that restores the link. The chosen colour theme is untouched:
 * the red is a class on <body>, removed on reconnect.
 */
export function KillSwitch() {
  const [killed, setKilled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/network?light=1', { headers: authHeaders() });
      if (!r.ok) return;
      const j = await r.json();
      const k = !!j.global?.killSwitch?.active;
      setKilled(k);
      setHudState({ linkKilled: k });
    } catch { /* gateway unreachable: keep last known state */ }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    document.body.classList.toggle('jarvis-killed', killed === true);
    return () => document.body.classList.remove('jarvis-killed');
  }, [killed]);

  const toggle = async () => {
    if (busy || killed === null) return;
    const next = !killed;
    setBusy(true);
    try {
      const r = await fetch('/api/network', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ action: 'kill_switch', active: next, reason: next ? 'header kill switch' : '' }),
      });
      if (!r.ok) throw new Error(String(r.status));
      setKilled(next);
      setHudState({ linkKilled: next });
      logTerminal(
        next
          ? 'KILL SWITCH ENGAGED: LINK TO EVERY PROVIDER CUT AT THE GATEWAY. NO CALL LEAVES UNTIL YOU RECONNECT.'
          : 'CONNECTION RESTORED: PROVIDERS REACHABLE AGAIN.',
        next ? 'alert' : 'info',
      );
    } catch {
      logTerminal('KILL SWITCH DID NOT CHANGE — NETWORK PANEL UNREACHABLE, LINK UNCHANGED.', 'warn');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      aria-label={killed ? 'Reconnect providers' : 'Cut connection to all providers'}
      aria-pressed={killed === true}
      title={killed
        ? 'The link to all providers is cut. Press CONNECT to bring JARVIS back online.'
        : 'Kill switch: instantly cuts the connection to every provider (chat, voice, agents). Press again to reconnect.'}
      disabled={busy || killed === null}
      onClick={() => void toggle()}
      className={`hud-btn px-2.5 py-1 font-mono-tech text-xs ${killed ? 'jarvis-connect-btn' : 'jarvis-kill-btn'}`}
    >
      {/* The control always says its own name. Until the gateway answers it reads KILL SWITCH and is
          disabled, so the one label nobody should have to hunt for is never replaced by a placeholder. */}
      {killed ? 'CONNECT' : 'KILL SWITCH'}
    </button>
  );
}
