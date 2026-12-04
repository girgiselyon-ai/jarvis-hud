import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { ADAPTERS, decideApproval, dispatch } from './_lib/gateway.js';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  if (!(await requireSession(req, res))) return;
  try {
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'Store not configured' });
      return;
    }
    const b = req.body ?? {};
    if (b.action === 'decide') {
      res.status(200).json(await decideApproval(db, String(b.approvalId ?? ''), String(b.fingerprint ?? ''), b.approve === true));
      return;
    }
    if (b.action === 'agent_run') {
      const agent: any = await db.collection('registry').findOne({ $or: [{ id: String(b.agentId ?? '') }, { _id: String(b.agentId ?? '') as any }] });
      if (!agent || agent.kind !== 'agent') {
        res.status(200).json({ status: 'denied', reason: 'agent not found' });
        return;
      }
      if (agent.status !== 'approved') {
        res.status(200).json({ status: 'denied', reason: 'agent is still a DRAFT, approve it first' });
        return;
      }
      if (agent.needs) {
        res.status(200).json({ status: 'denied', reason: `this agent needs ${agent.needs === 'mcp' ? 'an MCP client' : 'an agent runner'}, which JARVIS does not have yet` });
        return;
      }
      const ref = String(agent.authRef ?? '');
      const pid = ref.startsWith('net:') ? ref.slice(4) : String(agent.provider ?? '');
      if (!ADAPTERS[pid]) {
        res.status(200).json({ status: 'denied', reason: 'agent has no gateway provider; set authRef to net:<provider>' });
        return;
      }
      res.status(200).json({
        ...(await dispatch(db, { provider: pid, model: agent.model ? String(agent.model) : undefined, sensitivity: String(b.sensitivity ?? 'internal'), prompt: String(b.prompt ?? ''), approvalId: b.approvalId ? String(b.approvalId) : undefined, agentId: String(agent.id ?? agent.name ?? '') })),
        agent: agent.name,
      });
      return;
    }
    res.status(200).json(
      await dispatch(db, {
        provider: String(b.provider ?? ''),
        model: b.model ? String(b.model) : undefined,
        sensitivity: String(b.sensitivity ?? 'internal'),
        prompt: String(b.prompt ?? ''),
        approvalId: b.approvalId ? String(b.approvalId) : undefined,
      }),
    );
  } catch (e: any) {
    await resetDb();
    res.status(502).json({ error: 'Gateway store unreachable', detail: String(e?.message ?? e).slice(0, 100) });
  }
}
