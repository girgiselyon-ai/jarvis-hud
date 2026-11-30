import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorizePilotRead,workspaceCatalogState,type AccessGrant} from '../api/_lib/access.ts';
import {closedEnrollmentContext} from '../api/_lib/owner.ts';
const ctx=closedEnrollmentContext({issuer:'google',subject:'A',sessionId:'S'},[{issuer:'google',subject:'A',ownerId:'A',workspaceId:'WA'}]);
const grant:AccessGrant={ownerId:'A',workspaceId:'WA',connectionId:'C',product:'gmail',level:'read',status:'live',expiresAt:2000,grantedScopes:['https://www.googleapis.com/auth/gmail.readonly'],approvedActions:['read']};
test('pilot executes allowlisted read only',()=>{assert.equal(authorizePilotRead(ctx,grant,'C','gmail.messages.get',1000).action,'read');});
test('broader grants never activate unknown write/send/delete operations',()=>{for(const op of ['gmail.messages.send','gmail.messages.modify','gmail.messages.trash','calendar.events.insert','__proto__','toString'])assert.throws(()=>authorizePilotRead(ctx,{...grant,level:'read_write',approvedActions:['read','write','send','delete']},'C',op,1000));});
test('grant must match tenant/account/product/scope/status/expiry',()=>{for(const bad of [{ownerId:'B'},{workspaceId:'WB'},{connectionId:'other'},{product:'calendar'},{grantedScopes:[]},{approvedActions:[]},{status:'reauth'},{level:'off'},{expiresAt:900},{expiresAt:NaN}])assert.throws(()=>authorizePilotRead(ctx,{...grant,...bad} as AccessGrant,'C','gmail.messages.get',1000));});
test('all Workspace product cards remain off and explicit pending, no fake live connectors',()=>{const catalog=workspaceCatalogState();assert.equal(catalog.length,12);assert(catalog.every(x=>!x.enabled&&x.level==='off'));assert(catalog.some(x=>x.id==='keep'));assert(catalog.some(x=>x.id==='forms'));});

test('personal-account catalog does not offer Keep or unverified Chat/Meet connections',()=>{const c=workspaceCatalogState();assert.equal(c.find(x=>x.id==='keep')?.availability,'unavailable_personal');for(const id of ['chat','meet'])assert.equal(c.find(x=>x.id===id)?.availability,'capability_review_required');assert(c.every(x=>x.audience==='personal_google_accounts'));});
