/**
 * Pure, dependency-free tool declarations: this module is imported by the
 * /api/chat serverless function, so it must not pull the browser SDK in.
 */
export interface JsonSchema {
  type: 'OBJECT' | 'STRING' | 'BOOLEAN' | 'NUMBER' | 'ARRAY';
  description?: string;
  enum?: string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
}

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters?: JsonSchema;
}

/** Shared by the browser bundle and the /api/chat serverless proxy. */
export const SYSTEM_INSTRUCTION =
  'You are J.A.R.V.I.S., an advanced tactical AI assistant. Keep responses concise, analytical, calm, and delivered with subtle dry British wit. Address the user as Sir. When asked to change HUD modes, run scans, or toggle subsystems, execute the corresponding tool call immediately and confirm briefly.';

export const TEXT_MODEL = 'gemini-2.5-flash';

/**
 * Native-audio Live models, newest first. The first one the key is entitled
 * to wins; the console logs each refusal before falling through.
 */
export const LIVE_MODELS = [
  'gemini-2.5-flash-native-audio-preview-09-2025',
  'gemini-live-2.5-flash-preview',
  'gemini-2.0-flash-live-001',
];

export const JARVIS_VOICE = 'Fenrir';

/**
 * Tool vocabulary -> HUD subsystem rows. The spoken/typed protocol names map
 * onto the five switch rows rendered in the subsystem matrix.
 */
export const SUBSYSTEM_ALIASES: Record<string, string> = {
  thrusters: 'neural',
  weapons: 'defense',
  shields: 'thermal',
  diagnostics: 'radar',
  comms: 'comms',
  neural: 'neural',
  radar: 'radar',
  thermal: 'thermal',
  defense: 'defense',
};

export const functionDeclarations: ToolDeclaration[] = [
  {
    name: 'set_hud_protocol',
    description:
      'Switch the HUD colour protocol. mark7 = cyan standard, stealth = emerald recon, combat = crimson tactical. Logs the protocol shift.',
    parameters: {
      type: 'OBJECT' as const,
      properties: {
        protocol: {
          type: 'STRING' as const,
          enum: ['mark7', 'stealth', 'combat'],
          description: 'Target HUD protocol.',
        },
      },
      required: ['protocol'],
    },
  },
  {
    name: 'toggle_subsystem',
    description:
      'Toggle one subsystem switch on the left-hand subsystem matrix. thrusters maps to NEURAL NET, weapons to DEFENSE GRID, shields to THERMAL OPTICS, diagnostics to SONAR/RADAR, comms to COMMS UPLINK.',
    parameters: {
      type: 'OBJECT' as const,
      properties: {
        subsystem: {
          type: 'STRING' as const,
          enum: ['thrusters', 'weapons', 'shields', 'diagnostics', 'comms'],
          description: 'Subsystem to switch.',
        },
        state: {
          type: 'BOOLEAN' as const,
          description: 'true to activate, false to stand by.',
        },
      },
      required: ['subsystem', 'state'],
    },
  },
  {
    name: 'trigger_tactical_scan',
    description:
      'Run a high-speed tactical radar sweep: flashes the diagnostic overlay, repositions contact blips and returns a summary of detected contacts.',
    parameters: {
      type: 'OBJECT' as const,
      properties: {},
    },
  },
  {
    name: 'trigger_alert',
    description:
      'Raise an alert on the top status banner and flash the HUD alert state. nominal clears the alert.',
    parameters: {
      type: 'OBJECT' as const,
      properties: {
        level: {
          type: 'STRING' as const,
          enum: ['nominal', 'caution', 'critical'],
          description: 'Alert severity.',
        },
        reason: {
          type: 'STRING' as const,
          description: 'Short reason shown on the status banner.',
        },
      },
      required: ['level', 'reason'],
    },
  },
];
