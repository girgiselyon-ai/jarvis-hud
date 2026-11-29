// Markdown-defined agents. Idea inspired by Mark-LVII (CC BY-NC 4.0), see NOTICE.md. Independent TypeScript implementation.
import { brainAudit } from './brain.js';
import { ADAPTERS, dlp } from './gateway.js';

type Doc = Record<string, any>;
const now = () => new Date().toISOString();

export interface ParsedAgent {
  name: string;
  description: string;
  provider: string;
  maxSteps: number;
  maxUsd: number;
  tools: string[];
  prompt: string;
}

/** Format: optional `---` front matter with key: value lines, then the Markdown body is the agent's instructions. */
export function parseAgentMd(src: string): { ok: true; agent: ParsedAgent } | { ok: false; error: string } {
  const text = String(src ?? '').replace(/\r\n/g, '\n');
  if (text.length > 6000) return { ok: false, error: 'agent file is too long (6000 chars max)' };
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const meta: Record<string, string> = {};
  let body = text;
  if (m) {
    body = m[2];
    for (const line of m[1].split('\n')) {
      const k = /^([A-Za-z_]+)\s*:\s*(.*)$/.exec(line.trim());
      if (k) meta[k[1].toLowerCase()] = k[2].trim();
    }
  }
  const name = (meta.name ?? '').slice(0, 60);
  if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{1,59}$/.test(name)) return { ok: false, error: 'name is required (2-60 letters, numbers, space, - or _)' };
  const prompt = body.trim();
  if (prompt.length < 10) return { ok: false, error: 'the Markdown body (instructions) is too short' };
  const provider = (meta.provider ?? 'groq').toLowerCase();
  if (!ADAPTERS[provider]) return { ok: false, error: `unknown provider "${provider}"` };
  const d = dlp(text);
  if (!d.clean) return { ok: false, error: `DLP blocked: ${d.findings.join(', ')}` };
  const maxSteps = Math.min(8, Math.max(1, Number(meta.maxsteps) || 5));
  const maxUsd = Number.isFinite(Number(meta.maxusd)) && meta.maxusd !== '' ? Math.min(1, Math.max(0, Number(meta.maxusd))) : 0.1;
  const tools = (meta.tools ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
  return { ok: true, agent: { name, description: (meta.description ?? '').slice(0, 200), provider, maxSteps, maxUsd, tools, prompt } };
}

export async function saveAgent(db: any, source: string, id?: string): Promise<Doc> {
  const p = parseAgentMd(source);
  if (!p.ok) return { ok: false, error: p.error };
  const col = db.collection('agents_md');
  const _id = id || `agent-${p.agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const prev: Doc | null = await col.findOne({ _id });
  // Any edit sends the agent back to DRAFT: approval covers exactly the text that was reviewed.
  await col.updateOne({ _id }, { $set: { ...p.agent, source, status: 'draft', updatedAt: now(), createdAt: prev?.createdAt ?? now() } }, { upsert: true });
  await brainAudit(db, 'agent_saved', p.agent.provider, `${p.agent.name} (draft)`);
  return { ok: true, id: _id };
}

export async function setAgentStatus(db: any, id: string, status: 'approved' | 'draft'): Promise<Doc> {
  const a: Doc | null = await db.collection('agents_md').findOne({ _id: id });
  if (!a) return { ok: false, error: 'agent not found' };
  await db.collection('agents_md').updateOne({ _id: id }, { $set: { status, updatedAt: now() } });
  await brainAudit(db, status === 'approved' ? 'agent_approved' : 'agent_unapproved', a.provider, a.name);
  return { ok: true };
}

export async function deleteAgent(db: any, id: string): Promise<Doc> {
  await db.collection('agents_md').deleteOne({ _id: id });
  await brainAudit(db, 'agent_deleted', '-', id.slice(0, 60));
  return { ok: true };
}

export async function listAgents(db: any): Promise<Doc[]> {
  const rows: Doc[] = await db.collection('agents_md').find({}).sort({ name: 1 }).limit(50).toArray();
  return rows.map((r) => ({ ...r, id: r._id }));
}
