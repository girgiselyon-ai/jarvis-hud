/** Signed inbound webhooks (phase 3). POST only, no session: the HMAC signature is the authentication.
 *  A delivery with no valid signature is recorded as rejected, opens an incident, and runs nothing. */
import { verifyGithubSignature, hookSecret, recordHook, deadLetter, openIncident, dispatchHook } from './_lib/hooks.js';

export const config = { api: { bodyParser: false } };

async function readRaw(req: any): Promise<string> {
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'POST only' });
    return;
  }
  let raw = '';
  try {
    raw = await readRaw(req);
  } catch {
    res.status(400).json({ ok: false, error: 'the body could not be read' });
    return;
  }
  const { getDb } = await import('./_lib/db.js');
  const db = await getDb();
  if (!db) {
    res.status(503).json({ ok: false, error: 'storage is not reachable' });
    return;
  }
  const event = String(req.headers['x-github-event'] ?? 'unknown');
  const delivery = String(req.headers['x-github-delivery'] ?? '');
  const secret = hookSecret();
  if (!secret) {
    // No secret configured means nothing can be verified, so nothing is trusted.
    await deadLetter(db, { source: 'github', event, delivery, reason: 'no webhook secret is configured on the deployment' });
    await openIncident(db, { kind: 'webhook_unconfigured', severity: 'medium', summary: 'a delivery arrived but no webhook secret is set', diagnosis: 'set GITHUB_WEBHOOK_SECRET in the deployment env and add the same secret on the GitHub webhook' });
    res.status(503).json({ ok: false, error: 'no webhook secret is configured' });
    return;
  }
  if (!verifyGithubSignature(raw, String(req.headers['x-hub-signature-256'] ?? ''), secret)) {
    await recordHook(db, { source: 'github', event, delivery, state: 'rejected', reason: 'signature did not match' });
    await openIncident(db, { kind: 'webhook_bad_signature', severity: 'high', summary: 'a delivery with a bad signature was rejected', diagnosis: 'someone sent a delivery with the wrong secret, or the secret on GitHub does not match the deployment' });
    res.status(401).json({ ok: false, error: 'signature did not match' });
    return;
  }
  let payload: unknown = null;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    await deadLetter(db, { source: 'github', event, delivery, reason: 'the body was signed but is not valid JSON' });
    await openIncident(db, { kind: 'webhook_bad_payload', severity: 'low', summary: 'a signed delivery carried no readable JSON', diagnosis: 'check the sending side; the signature was valid' });
    res.status(400).json({ ok: false, error: 'the body is not valid JSON' });
    return;
  }
  const action = await dispatchHook(db, { event, payload });
  const id = await recordHook(db, { source: 'github', event, delivery, state: 'accepted', action, payload });
  res.status(200).json({ ok: true, id, action });
}
