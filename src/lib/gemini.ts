import { GoogleGenAI, Modality } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import {
  JARVIS_VOICE,
  LIVE_MODELS,
  SUBSYSTEM_ALIASES,
  SYSTEM_INSTRUCTION,
  TEXT_MODEL,
  functionDeclarations,
} from './tools';
import {
  contactSummary,
  refreshRadarContacts,
  setHudTheme,
  setSubsystemActive,
  triggerAlert,
  triggerScanEffect,
} from './hudActions';
import { getHudState, logTerminal } from './store';

export { JARVIS_VOICE, LIVE_MODELS, SUBSYSTEM_ALIASES, SYSTEM_INSTRUCTION, TEXT_MODEL, functionDeclarations };

export interface ServerStatus {
  configured: boolean;
  liveModel: string | null;
}

/** The key lives only in the server environment; this reports whether it is bound. */
export async function fetchServerStatus(): Promise<ServerStatus> {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) return { configured: false, liveModel: null };
    const data = (await response.json()) as ServerStatus;
    return { configured: Boolean(data.configured), liveModel: data.liveModel ?? null };
  } catch {
    return { configured: false, liveModel: null };
  }
}

/**
 * Mints a single-use ephemeral Live token and builds a client bound to it.
 * The browser never receives the long-lived API key.
 */
export async function mintLiveClient(): Promise<GoogleGenAI> {
  const response = await fetch('/api/live-token', { method: 'POST' });
  const data: { token?: string; error?: string } = await response.json();
  if (!response.ok || !data.token) {
    throw new Error(data.error ?? 'live token unavailable');
  }
  return new GoogleGenAI({ apiKey: data.token, httpOptions: { apiVersion: 'v1alpha' } });
}

export interface ToolResult {
  status: 'executed' | 'failed';
  detail?: string;
  contacts?: string;
  protocol?: string;
  subsystem?: string;
  active?: boolean;
  level?: string;
  reason?: string;
}

/** Executes a HUD tool call from either the Live session or the text console. */
export function executeToolCall(name: string, args: Record<string, unknown>): ToolResult {
  switch (name) {
    case 'set_hud_protocol': {
      const protocol = String(args.protocol ?? '').toLowerCase();
      if (protocol !== 'mark7' && protocol !== 'stealth' && protocol !== 'combat') {
        return { status: 'failed', detail: `unknown protocol "${protocol}"` };
      }
      setHudTheme(protocol);
      return { status: 'executed', protocol };
    }
    case 'toggle_subsystem': {
      const requested = String(args.subsystem ?? '').toLowerCase();
      const id = SUBSYSTEM_ALIASES[requested];
      const state = Boolean(args.state);
      if (!id) return { status: 'failed', detail: `unknown subsystem "${requested}"` };
      const ok = setSubsystemActive(id, state);
      if (!ok) return { status: 'failed', detail: `subsystem "${requested}" not present` };
      return { status: 'executed', subsystem: requested, active: state };
    }
    case 'trigger_tactical_scan': {
      triggerScanEffect();
      refreshRadarContacts();
      const contacts = contactSummary();
      const activeCount = getHudState().subsystems.filter((s) => s.active).length;
      logTerminal(`FULL-SPECTRUM DIAGNOSTIC & PERIMETER SWEEP INITIATED... (${activeCount} SUBSYSTEMS ONLINE)`, 'info');
      return { status: 'executed', contacts, detail: `${getHudState().subsystems.length} subsystems monitored` };
    }
    case 'trigger_alert': {
      const level = String(args.level ?? 'nominal').toLowerCase();
      const reason = String(args.reason ?? '');
      if (level !== 'nominal' && level !== 'caution' && level !== 'critical') {
        return { status: 'failed', detail: `unknown alert level "${level}"` };
      }
      triggerAlert(level, reason);
      return { status: 'executed', level, reason };
    }
    default:
      return { status: 'failed', detail: `unregistered tool "${name}"` };
  }
}

export function liveConfig() {
  return {
    responseModalities: [Modality.AUDIO],
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: { voiceName: JARVIS_VOICE },
      },
    },
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    tools: [{ functionDeclarations: functionDeclarations as unknown as FunctionDeclaration[] }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}
