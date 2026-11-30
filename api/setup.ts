import { getDb } from './_lib/db.js';
import { createSession, getSession, safeEqual } from './_lib/session.js';
import {
  hashPasscode, hashRecovery, needsSetup, newRecoveryCode, setupState,
  validateOwnerName, validatePasscode, verifyPasscode, verifyRecovery, type OwnerRecord,
} from './_lib/owner-setup.js';

const COL = 'owner_setup';

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'Store not configured' });
      return;
    }
    const col = db.collection(COL);
    // The existing instance keeps its server passcode and never sees first-run setup.
    const legacy = !!process.env.MEMORY_TOKEN;
    const owner = (await col.findOne({ _id: 'owner' as any })) as (OwnerRecord & { _id: string }) | null;

    if (req.method === 'GET') {
      res.status(200).json({ needsSetup: needsSetup(owner, legacy), ownerName: owner?.name ?? null });
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method not allowed' });
      return;
    }
    const action = String(req.body?.action ?? 'create');

    if (action === 'create') {
      if (!needsSetup(owner, legacy)) {
        res.status(409).json({ error: 'This instance already has an owner. Use the passcode or the recovery code.' });
        return;
      }
      const name = String(req.body?.ownerName ?? '');
      const passcode = String(req.body?.passcode ?? '');
      const nameError = validateOwnerName(name);
      if (nameError) { res.status(400).json({ error: nameError }); return; }
      const passError = validatePasscode(passcode);
      if (passError) { res.status(400).json({ error: passError }); return; }

      const recoveryCode = newRecoveryCode();
      const record: OwnerRecord = {
        name: name.trim(),
        passcode: hashPasscode(passcode),
        recoveryHash: hashRecovery(recoveryCode),
        createdAt: new Date().toISOString(),
      };
      // Claim the instance exactly once, even if two requests arrive together.
      try {
        await col.insertOne({ _id: 'owner' as any, ...record });
      } catch {
        res.status(409).json({ error: 'This instance already has an owner.' });
        return;
      }
      const csrf = await createSession(req, res);
      // The recovery code is returned once, to be written down by its owner. It is never stored in clear.
      res.status(200).json({ ok: true, csrf, recoveryCode });
      return;
    }

    if (action === 'recover') {
      if (setupState(owner) === 'needs_setup') {
        res.status(409).json({ error: 'This instance has no owner yet.' });
        return;
      }
      const attempts = db.collection<{ _id: string; n: number; since: Date }>('setup_attempts');
      const rec = await attempts.findOne({ _id: 'recover' });
      const windowOk = rec && Date.now() - rec.since.getTime() < 10 * 60_000;
      if (windowOk && rec.n >= 5) {
        res.status(429).json({ error: 'Too many recovery attempts. Wait a few minutes.' });
        return;
      }
      const code = String(req.body?.recoveryCode ?? '');
      const newPasscode = String(req.body?.newPasscode ?? '');
      const passError = validatePasscode(newPasscode);
      if (passError) { res.status(400).json({ error: passError }); return; }
      if (!code || !verifyRecovery(code, owner!.recoveryHash)) {
        await attempts.updateOne({ _id: 'recover' }, windowOk ? { $inc: { n: 1 } } : { $set: { n: 1, since: new Date() } }, { upsert: true });
        res.status(401).json({ error: 'That recovery code does not match.' });
        return;
      }
      await attempts.deleteOne({ _id: 'recover' });
      // The code just used is spent: a fresh one replaces it and is shown once, so a leaked old code stops working.
      const freshCode = newRecoveryCode();
      await col.updateOne({ _id: 'owner' as any }, { $set: { passcode: hashPasscode(newPasscode), recoveryHash: hashRecovery(freshCode) } });
      const csrf = await createSession(req, res);
      res.status(200).json({ ok: true, csrf, recoveryCode: freshCode });
      return;
    }

    if (action === 'change') {
      const session = await getSession(req, true);
      if (!session) { res.status(401).json({ error: 'Passcode required' }); return; }
      const current = String(req.body?.currentPasscode ?? '');
      const next = String(req.body?.newPasscode ?? '');
      const name = String(req.body?.ownerName ?? owner?.name ?? 'Owner');
      const passError = validatePasscode(next);
      if (passError) { res.status(400).json({ error: passError }); return; }
      const envOk = !!process.env.MEMORY_TOKEN && !!current && safeEqual(current, process.env.MEMORY_TOKEN);
      const ownerOk = !!owner?.passcode && !!current && verifyPasscode(current, owner.passcode);
      // Same lockout as recovery: a stolen session must not be able to guess the current passcode without limit.
      const tries = db.collection<{ _id: string; n: number; since: Date }>('setup_attempts');
      const trec = await tries.findOne({ _id: 'change' });
      const tWindow = trec && Date.now() - trec.since.getTime() < 10 * 60_000;
      if (tWindow && trec.n >= 5) { res.status(429).json({ error: 'Too many wrong passcodes. Wait a few minutes.' }); return; }
      if (!envOk && !ownerOk) {
        await tries.updateOne({ _id: 'change' }, tWindow ? { $inc: { n: 1 } } : { $set: { n: 1, since: new Date() } }, { upsert: true });
        res.status(401).json({ error: 'The current passcode is not correct.' });
        return;
      }
      await tries.deleteOne({ _id: 'change' });
      if (owner) {
        await col.updateOne({ _id: 'owner' as any }, { $set: { passcode: hashPasscode(next) } });
        res.status(200).json({ ok: true });
        return;
      }
      // A legacy instance (server passcode only) records its owner on the first passcode change.
      const nameError = validateOwnerName(name);
      if (nameError) { res.status(400).json({ error: nameError }); return; }
      const recoveryCode = newRecoveryCode();
      try {
        await col.insertOne({
          _id: 'owner' as any,
          name: name.trim(),
          passcode: hashPasscode(next),
          recoveryHash: hashRecovery(recoveryCode),
          createdAt: new Date().toISOString(),
        });
      } catch {
        res.status(409).json({ error: 'The owner was recorded a moment ago. Try again.' });
        return;
      }
      res.status(200).json({ ok: true, recoveryCode });
      return;
    }

    res.status(400).json({ error: 'unknown action' });
  } catch (e: any) {
    res.status(502).json({ error: 'Setup store unreachable', detail: String(e?.message ?? e).slice(0, 100) });
  }
}
