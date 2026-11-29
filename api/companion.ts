import { getDb, resetDb } from './_lib/db.js';
import { requireSession } from './_lib/session.js';
import { authDevice, createPairCode, decideCommand, pairDevice, pollCommands, queueCommand, reportResult, revokeDevice, WHITELIST, APPROVAL_SECONDS } from './_lib/companion.js';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const b = req.body ?? {};
  const bearer = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '');
  try {
    // Device side: pairing (needs a valid one-time code), poll and report (need a device token). No HUD session involved.
    if (req.method === 'POST' && ['pair', 'poll', 'report'].includes(String(b.action))) {
      const db = await getDb();
      if (!db) { res.status(503).json({ error: 'Store not configured' }); return; }
      if (b.action === 'pair') {
        const r = await pairDevice(db, String(b.code ?? ''), String(b.name ?? ''));
        res.status(r.ok ? 200 : 403).json(r.ok ? { token: r.token, deviceId: r.deviceId, whitelist: Object.keys(WHITELIST) } : { error: r.error });
        return;
      }
      const dev = await authDevice(db, bearer);
      if (!dev) { res.status(401).json({ error: 'unknown or revoked device' }); return; }
      const gl: any = await db.collection('net_policy').findOne({ _id: 'global' });
      if (gl?.killSwitch?.active) { res.status(423).json({ error: 'kill switch active', commands: [] }); return; }
      if (b.action === 'poll') {
        res.status(200).json({ commands: await pollCommands(db, dev) });
        return;
      }
      res.status(200).json({ ok: await reportResult(db, dev, String(b.id ?? ''), b.ok === true, b.result, b.image) });
      return;
    }

    // HUD side: needs the signed-in session.
    if (!(await requireSession(req, res))) return;
    const db = await getDb();
    if (!db) { res.status(503).json({ error: 'Store not configured' }); return; }
    if (req.method === 'POST') {
      const a = String(b.action ?? '');
      if (a === 'pair_code') {
        res.status(200).json(await createPairCode(db));
        return;
      }
      if (a === 'queue') {
        const r = await queueCommand(db, String(b.deviceId ?? ''), b.type, b.args, b.source === 'model' ? 'model' : 'user');
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      } else if (a === 'approve' || a === 'reject') {
        const r = await decideCommand(db, String(b.id ?? ''), a === 'approve', String(b.hash ?? ''));
        if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      } else if (a === 'revoke') {
        if (!(await revokeDevice(db, String(b.id ?? '')))) { res.status(400).json({ error: 'unknown device' }); return; }
      } else {
        res.status(400).json({ error: 'unknown action' });
        return;
      }
    } else if (req.method === 'GET' && req.query?.image) {
      const c: any = await db.collection('dev_commands').findOne({ _id: String(req.query.image) });
      res.status(200).json({ image: c?.image ?? null });
      return;
    } else if (req.method !== 'GET') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const devices = (await db.collection('dev_devices').find({}).toArray()).map((d: any) => ({ id: d._id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen, revoked: d.revoked }));
    const commands = (await db.collection('dev_commands').find({}).sort({ createdAt: -1 }).limit(20).toArray()).map((c: any) => ({ id: c._id, deviceId: c.deviceId, type: c.type, args: c.args, status: c.status, source: c.source ?? 'user', hash: c.hash ?? '', hasImage: !!c.image, createdAt: c.createdAt, approvedUntil: c.approvedUntil ?? null, result: c.result ?? null }));
    res.status(200).json({ devices, commands, whitelist: WHITELIST, approvalSeconds: APPROVAL_SECONDS });
  } catch {
    await resetDb();
    res.status(502).json({ error: 'store unreachable' });
  }
}
