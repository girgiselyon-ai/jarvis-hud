import crypto from 'node:crypto';

type Doc = Record<string, any>;

export const BRAINS = ['groq', 'openai', 'gemini'] as const;
export type BrainId = (typeof BRAINS)[number];

const EXTERNAL: Record<string, { url: string; model: string; label: string }> = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', label: 'OpenAI' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.0-flash', label: 'Gemini' },
};

export type BrainPlan =
  | { kind: 'groq'; brain: BrainId; fallback?: string }
  | { kind: 'mock'; brain: BrainId; label: string }
  | { kind: 'real'; brain: BrainId; label: string; url: string; model: string; secret: string };

export function masterKey(): Buffer | null {
  const raw = process.env.JARVIS_MASTER_KEY;
  if (!raw || raw.length < 32) return null;
  return crypto.scryptSync(raw, 'jarvis-net-v1', 32);
}

export function openSecret(provider: string, rec: Doc, key: Buffer): string {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
  d.setAAD(Buffer.from(provider));
  d.setAuthTag(Buffer.from(rec.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(rec.ct, 'base64')), d.final()]).toString('utf8');
}

export async function brainAudit(db: any, type: string, target: string, detail = ''): Promise<void> {
  try {
    await db.collection('net_audit').insertOne({ at: new Date().toISOString(), type, target, detail: detail.slice(0, 160) });
  } catch {
    /* audit must never break a chat */
  }
}

/**
 * The server decides the brain for every chat from the stored selection.
 * Anything that stops the selected provider from running (kill switch, network
 * off, missing/failed key, disabled) is an explicit, logged fallback to Groq.
 */
export async function planBrain(db: any): Promise<BrainPlan> {
  if (!db) return { kind: 'groq', brain: 'groq' };
  const sel: Doc | null = await db.collection('net_policy').findOne({ _id: 'brain' });
  const brain = (BRAINS as readonly string[]).includes(sel?.brain) ? (sel!.brain as BrainId) : 'groq';
  if (brain === 'groq') return { kind: 'groq', brain };
  const ext = EXTERNAL[brain];
  const [gl, pol, cred] = await Promise.all([
    db.collection('net_policy').findOne({ _id: 'global' }),
    db.collection('net_policy').findOne({ _id: brain }),
    db.collection('net_credentials').findOne({ _id: brain }),
  ]);
  const fb = async (why: string): Promise<BrainPlan> => {
    await brainAudit(db, 'brain_fallback', brain, why);
    return { kind: 'groq', brain, fallback: `${ext.label} unavailable (${why}); used Groq` };
  };
  if (gl?.killSwitch?.active) return fb('kill switch active');
  if (pol?.mode === 'mock') return { kind: 'mock', brain, label: ext.label };
  if (gl?.networkEnabled !== true) return fb('network disabled');
  if (!pol?.enabled) return fb('provider disabled');
  if (!cred) return fb('no key');
  if (cred.status === 'failed') return fb('key failed verification');
  const key = masterKey();
  if (!key) return fb('master key missing');
  let secret = '';
  try {
    secret = openSecret(brain, cred, key);
  } catch {
    return fb('key unreadable');
  }
  const model = Array.isArray(pol.allowedModels) && pol.allowedModels[0] ? String(pol.allowedModels[0]) : ext.model;
  return { kind: 'real', brain, label: ext.label, url: ext.url, model, secret };
}
