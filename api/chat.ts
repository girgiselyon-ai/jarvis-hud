/**
 * Pure, dependency-free tool declarations: this module is imported by the
 * /api/chat serverless function, so it must not pull the browser SDK in.
 */
interface JsonSchema {
  type: 'OBJECT' | 'STRING' | 'BOOLEAN' | 'NUMBER' | 'ARRAY';
  description?: string;
  enum?: string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
}

interface ToolDeclaration {
  name: string;
  description: string;
  parameters?: JsonSchema;
}

/** Shared by the browser bundle and the /api/chat serverless proxy. */
const SYSTEM_INSTRUCTION =
  'You are J.A.R.V.I.S., an advanced tactical AI assistant. Keep responses concise, analytical, calm, and delivered with subtle dry British wit. Address the user as Sir. When asked to change HUD modes, run scans, or toggle subsystems, execute the corresponding tool call immediately and confirm briefly.';

const TEXT_MODEL = 'gemini-2.5-flash';

/**
 * Native-audio Live models, newest first. The first one the key is entitled
 * to wins; the console logs each refusal before falling through.
 */
const LIVE_MODELS = [
  'gemini-2.5-flash-native-audio-preview-09-2025',
  'gemini-live-2.5-flash-preview',
  'gemini-2.0-flash-live-001',
];

const JARVIS_VOICE = 'Fenrir';

/**
 * Tool vocabulary -> HUD subsystem rows. The spoken/typed protocol names map
 * onto the five switch rows rendered in the subsystem matrix.
 */
const SUBSYSTEM_ALIASES: Record<string, string> = {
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

const functionDeclarations: ToolDeclaration[] = [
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

/**
 * Text-console proxy. This file is intentionally self-contained (no imports at
 * all) so the serverless bundle can never fail on a module-resolution error.
 * It mirrors the constants in ./_tools.ts, which the browser bundle uses.
 */
export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  const key = process.env.API_KEY;
  if (!key) {
    res.status(503).json({ error: 'API key not configured on the server' });
    return;
  }

  const contents = req.body?.contents;
  if (!Array.isArray(contents) || contents.length === 0) {
    res.status(400).json({ error: 'contents[] required' });
    return;
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${TEXT_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
          tools: [{ functionDeclarations }],
        }),
      },
    );
    const data: any = await response.json();
    if (!response.ok) {
      res.status(response.status).json({ error: data?.error?.message ?? 'generate failed' });
      return;
    }

    const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    const functionCalls = parts
      .filter((part) => part.functionCall)
      .map((part) => ({
        id: part.functionCall.id ?? '',
        name: part.functionCall.name ?? '',
        args: part.functionCall.args ?? {},
      }));

    res.status(200).json({ text, functionCalls });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'generate failed' });
  }
}
