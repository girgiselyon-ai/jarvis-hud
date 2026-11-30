import { assertOwner, type OwnerContext } from './owner.js';

export const WORKSPACE_PRODUCTS = ['gmail','calendar','drive','docs','sheets','slides','tasks','contacts','meet','chat','forms','keep'] as const;
export type WorkspaceProduct = typeof WORKSPACE_PRODUCTS[number];
export type AccessAction = 'read'|'write'|'send'|'share'|'delete'|'spend'|'deploy'|'security';
export type AccessLevel = 'off'|'read'|'read_write';
export interface AccessGrant {
  ownerId: string; workspaceId: string; connectionId: string; product: WorkspaceProduct;
  level: AccessLevel; status: 'live'|'off'|'reauth'; expiresAt: number;
  grantedScopes: readonly string[]; approvedActions: readonly AccessAction[];
}
export interface ConnectorOperation {
  product: WorkspaceProduct; action: AccessAction; requiredScopes: readonly string[];
}
export const PILOT_READ_OPERATIONS: Readonly<Record<string,ConnectorOperation>> = Object.freeze({
  'gmail.messages.list': {product:'gmail',action:'read',requiredScopes:['https://www.googleapis.com/auth/gmail.readonly']},
  'gmail.messages.get': {product:'gmail',action:'read',requiredScopes:['https://www.googleapis.com/auth/gmail.readonly']},
  'calendar.events.list': {product:'calendar',action:'read',requiredScopes:['https://www.googleapis.com/auth/calendar.events.readonly']},
});
/** An access level is not a provider capability and never substitutes for exact-action approval.
 * No mutation is executable in the pilot, even if broader OAuth scopes were granted. */
export function authorizePilotRead(ctx: OwnerContext, grant: AccessGrant, connectionId: string, operationId: string, now = Date.now()): ConnectorOperation {
  assertOwner(ctx);
  const op = Object.hasOwn(PILOT_READ_OPERATIONS,operationId) ? PILOT_READ_OPERATIONS[operationId] : undefined;
  if (!op || op.action !== 'read') throw Error('operation unavailable in pilot');
  if (grant.ownerId!==ctx.ownerId || grant.workspaceId!==ctx.workspaceId || grant.connectionId!==connectionId) throw Error('access denied');
  if (grant.product!==op.product || grant.status!=='live' || grant.level==='off' || !Number.isFinite(grant.expiresAt) || grant.expiresAt<=now) throw Error('access denied');
  if (!grant.approvedActions.includes('read') || !op.requiredScopes.every(s=>grant.grantedScopes.includes(s))) throw Error('scope or grant missing');
  // Return a detached immutable operation, never the grant or a secret.
  return Object.freeze({...op,requiredScopes:Object.freeze([...op.requiredScopes])});
}
export function workspaceCatalogState() {
  return WORKSPACE_PRODUCTS.map(id=>({id,level:'off' as const,enabled:false,
    stage: id==='gmail'||id==='calendar' ? 'pilot_pending_identity_gate' : 'planned_not_connected',
    audience: 'personal_google_accounts',
    availability: id==='keep' ? 'unavailable_personal' : id==='chat'||id==='meet' ? 'capability_review_required' : 'planned_consumer',
    reason: id==='keep' ? 'Current supported integration requires Workspace administrator delegation; unavailable in this personal-account release.' : id==='chat'||id==='meet' ? 'Admin-only capabilities unavailable; consumer subset requires endpoint and account eligibility verification.' : 'Not implemented or connected. Exact API scopes and eligibility must be verified before activation.',
    requiresCapabilityReview: true,
  }));
}
