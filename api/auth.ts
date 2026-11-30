import { getDb } from './_lib/db.js';
import { createSession, getIdleMinutes, getSession, revoke, safeEqual, setCookie } from './_lib/session.js';
import { verifyPasscode, type PasscodeRecord } from './_lib/owner-setup.js';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const gate = process.env.MEMORY_TOKEN;
  if (!gate) {
    res.status(503).json({ error: 'Passcode not configured on the server' });
    return;
  }
  try {
    if (req.method === 'GET') {
      const s = await getSession(req, false);
      if (!s) {
        res.status(401).json({ error: 'Passcode required' });
        return;
      }
      res.status(200).json({ ok: true, csrf: s.csrf, idleMinutes: await getIdleMinutes() });
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const action = String(req.body?.action ?? 'login');
    if (action === 'login') {
      const db = await getDb();
      if (!db) {
        res.status(503).json({ error: 'Store not configured' });
        return;
      }
      const attempts = db.collection<{ _id: string; n: number; since: Date }>('attempts');
      const rec = await attempts.findOne({ _id: 'login' });
      const windowOk = rec && Date.now() - rec.since.getTime() < 10 * 60_000;
      if (windowOk && rec.n >= 6) {
        res.status(429).json({ error: 'Too many attempts. Wait a few minutes.' });
        return;
      }
      const code = String(req.body?.passcode ?? '');
      // Two ways in: the server's env passcode (the existing instance) and the
      // owner's own passcode set at first run. Either one opens the same session.
      const envOk = !!code && safeEqual(code, gate);
      let ownerOk = false;
      if (!envOk && code) {
        const owner = await db.collection('owner_setup').findOne({ _id: 'owner' as any });
        const rec = owner?.passcode as PasscodeRecord | undefined;
        ownerOk = !!rec && verifyPasscode(code, rec);
      }
      if (!envOk && !ownerOk) {
        await attempts.updateOne(
          { _id: 'login' },
          windowOk ? { $inc: { n: 1 } } : { $set: { n: 1, since: new Date() } },
          { upsert: true },
        );
        res.status(401).json({ error: 'Passcode required' });
        return;
      }
      await attempts.deleteOne({ _id: 'login' });
      const csrf = await createSession(req, res);
      res.status(200).json({ ok: true, csrf, idleMinutes: await getIdleMinutes() });
      return;
    }
    const s = await getSession(req, true);
    if (!s) {
      res.status(401).json({ error: 'Passcode required' });
      return;
    }
    if (action === 'lock' || action === 'revoke_all') {
      await revoke(s._id, action === 'revoke_all');
      setCookie(res, '', 0);
      res.status(200).json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'unknown action' });
  } catch (e: any) {
    res.status(502).json({ error: 'Auth store unreachable', detail: String(e?.message ?? e).slice(0, 100) });
  }
}
