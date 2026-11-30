import { assertOwner, type OwnerContext } from './owner.js';
import crypto from 'node:crypto';
export type ArtifactState='planned'|'generated'|'save_pending'|'saved'|'failed';
export type TextFormat='txt'|'md'|'json'|'csv'|'ts'|'js'|'html'|'css'|'svg';
export type SaveTarget={kind:'drive';connectionId:string;folderId:string}|{kind:'device';deviceId:string;directory:string};
export interface ArtifactJob {id:string;ownerId:string;workspaceId:string;name:string;mime:string;bytes:number;sha256:string;state:ArtifactState;target:SaveTarget|null;providerReceipt:string|null;error:string|null;}
const MIME:Record<TextFormat,string>={txt:'text/plain',md:'text/markdown',json:'application/json',csv:'text/csv',ts:'text/typescript',js:'text/javascript',html:'text/html',css:'text/css',svg:'image/svg+xml'};
const SAFE_NAME=/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,99}$/;
const sha=(s:Uint8Array)=>crypto.createHash('sha256').update(s).digest('hex');
const csvCell=(v:unknown)=>{let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
/** Produces inert bytes only. HTML/SVG/source are never executed or embedded by this layer. */
export function serializeTextArtifact(format:TextFormat,input:unknown):Uint8Array {
 if(!Object.hasOwn(MIME,format))throw Error('unsupported format');
 let text:string;
 if(format==='json'){if(input===undefined)throw Error('JSON value required');text=JSON.stringify(input,null,2);if(typeof text!=='string')throw Error('JSON serialization failed');JSON.parse(text);}
 else if(format==='csv'){if(!Array.isArray(input)||input.some(r=>!Array.isArray(r)))throw Error('CSV rows required');const width=input[0]?.length??0;if(input.some(r=>r.length!==width))throw Error('inconsistent CSV width');text=input.map(r=>r.map(csvCell).join(',')).join('\r\n');}
 else {if(typeof input!=='string')throw Error('text required');text=input;}
 const bytes=new TextEncoder().encode(text);if(bytes.length>2_000_000)throw Error('artifact too large');return bytes;
}
export function createArtifactJob(ctx:OwnerContext,name:string,format:TextFormat,bytes:Uint8Array):ArtifactJob {
 assertOwner(ctx);if(!SAFE_NAME.test(name)||name.includes('..')||!name.endsWith('.'+format)||!Object.hasOwn(MIME,format))throw Error('invalid filename');
 if(bytes.length>2_000_000)throw Error('artifact too large');
 return {id:crypto.randomUUID(),ownerId:ctx.ownerId,workspaceId:ctx.workspaceId,name,mime:MIME[format],bytes:bytes.length,sha256:sha(bytes),state:'generated',target:null,providerReceipt:null,error:null};
}
function owns(ctx:OwnerContext,j:ArtifactJob){assertOwner(ctx);if(j.ownerId!==ctx.ownerId||j.workspaceId!==ctx.workspaceId)throw Error('access denied');}
/** Selecting a destination does not save, grant device access or approve a write. */
export function targetArtifact(ctx:OwnerContext,j:ArtifactJob,target:SaveTarget):ArtifactJob {
 owns(ctx,j);if(j.state!=='generated'&&j.state!=='save_pending')throw Error('invalid transition');
 if(target.kind==='drive'){if(!target.connectionId||!target.folderId)throw Error('Drive target required');}
 else if(target.kind==='device'){if(!target.deviceId||!target.directory||target.directory.includes('\0'))throw Error('device target required');}
 else throw Error('unsupported destination');
 return {...j,target:{...target},state:'save_pending',error:null};
}
export interface SaveReceipt {jobId:string;ownerId:string;workspaceId:string;target:SaveTarget;sha256:string;bytes:number;providerReceipt:string;}
/** A trusted storage/device adapter must obtain this receipt from actual read-back.
 * Never accept client/model text as a storage receipt. The caller authenticates adapter responses. */
export function verifyArtifactSave(ctx:OwnerContext,j:ArtifactJob,r:SaveReceipt):ArtifactJob {
 owns(ctx,j);if(j.state!=='save_pending'||!j.target)throw Error('save was not pending');
 if(r.jobId!==j.id||r.ownerId!==j.ownerId||r.workspaceId!==j.workspaceId||JSON.stringify(r.target)!==JSON.stringify(j.target)||r.sha256!==j.sha256||r.bytes!==j.bytes||!r.providerReceipt)throw Error('save not verified');
 return {...j,state:'saved',providerReceipt:r.providerReceipt,error:null};
}
export function artifactSummary(j:ArtifactJob):string {
 if(j.state==='saved')return `Saved ${j.name} to ${j.target?.kind}.`;
 if(j.state==='failed')return `Failed to save ${j.name}.`;
 if(j.state==='save_pending')return `Generated ${j.name}; save pending. Nothing is confirmed saved.`;
 return `Generated ${j.name}; not saved.`;
}
export function artifactPreview(j:ArtifactJob,bytes:Uint8Array):{kind:'text';name:string;text:string;warning:string} {
 if(sha(bytes)!==j.sha256)throw Error('preview hash mismatch');
 return {kind:'text',name:j.name,text:new TextDecoder().decode(bytes),warning:'Text preview only. Generated code, HTML and SVG are not executed. Not a confirmed save.'};
}
