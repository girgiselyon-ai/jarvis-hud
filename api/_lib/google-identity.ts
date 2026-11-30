import crypto from 'node:crypto';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { closedEnrollmentContext, type OwnerContext } from './owner.js';

const client = new OAuth2Client();
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export interface GoogleIdentityConfig {
  clientId: string;
  // Exact issuer/subject pin is provisioned after the first approved enrollment.
  enrolled: ReadonlyArray<{ issuer: string; subject: string; ownerId: string; workspaceId: string }>;
}
/** Additional claims check, AFTER Google's library validates signature, issuer, aud and times.
 * This function does not by itself authenticate a token or create an owner context. */
export function checkGoogleClaims(p: TokenPayload, expected: { clientId: string; nonce: string }, nowSeconds = Math.floor(Date.now() / 1000)): void {
  if (!expected.clientId || !expected.nonce || !p || !['https://accounts.google.com', 'accounts.google.com'].includes(p.iss)) throw Error('invalid identity');
  if (p.aud !== expected.clientId || (p.azp && p.azp !== expected.clientId)) throw Error('invalid identity');
  if (!p.sub || p.sub.length > 255 || !/^[\x21-\x7E]+$/.test(p.sub)) throw Error('invalid identity');
  if (p.email_verified !== true || typeof p.email !== 'string') throw Error('invalid identity');
  if (!Number.isInteger(p.exp) || p.exp <= nowSeconds || !Number.isInteger(p.iat) || p.iat > nowSeconds + 60 || p.iat > p.exp) throw Error('invalid identity');
  if (typeof p.nonce !== 'string' || p.nonce.length !== expected.nonce.length || !crypto.timingSafeEqual(Buffer.from(p.nonce), Buffer.from(expected.nonce))) throw Error('invalid identity');
}
/** No arbitrary email auto-enrollment. Closed enrollment must contain provider-verified sub.
 * Initial enrollment/migration is separately reviewed, not implemented here.
 * The first admitted identity uses the same ordinary-user path as later users;
 * no email match creates an elevated role or connector authorization. */
export async function verifyClosedGoogleIdentity(idToken: string, nonce: string, sessionId: string, config: GoogleIdentityConfig): Promise<OwnerContext> {
  if (!config.clientId || !idToken || idToken.length > 16384) throw Error('access unavailable');
  const ticket = await client.verifyIdToken({ idToken, audience: config.clientId });
  const payload = ticket.getPayload();
  if (!payload) throw Error('access unavailable');
  checkGoogleClaims(payload, { clientId: config.clientId, nonce });
  return closedEnrollmentContext({ issuer: 'https://accounts.google.com', subject: payload.sub, sessionId }, config.enrolled);
}

/** Browser-bound, one-use login challenge. Store only hashes of state/nonce/binding.
 * The binding is set as a Secure HttpOnly SameSite cookie by a future route.
 * Keep this flow disabled until session migration and all route isolation checks pass. */
export async function newGoogleLoginChallenge(db: any, clientId: string, now = Date.now()) {
  if (!clientId) throw Error('identity not configured');
  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');
  const browserBinding = crypto.randomBytes(32).toString('base64url');
  await db.collection('v2_login_challenges').insertOne({
    _id: sha(state), nonceHash: sha(nonce), bindingHash: sha(browserBinding), clientId,
    expiresAt: new Date(now + 300_000),
  });
  return { state, nonce, browserBinding };
}
export async function consumeGoogleLoginChallenge(db: any, input: {state: string; nonce: string; browserBinding: string}, clientId: string, now = Date.now()): Promise<void> {
  for (const v of Object.values(input)) if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(v)) throw Error('invalid login challenge');
  const result = await db.collection('v2_login_challenges').findOneAndDelete({
    _id: sha(input.state), nonceHash: sha(input.nonce), bindingHash: sha(input.browserBinding),
    clientId, expiresAt: { $gt: new Date(now) },
  }, { includeResultMetadata: false });
  if (!result) throw Error('invalid login challenge');
}
