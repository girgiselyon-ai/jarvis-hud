import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { decideApproval, dispatch } from './_lib/gateway.js';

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
