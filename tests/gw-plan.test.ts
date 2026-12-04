import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gwSummary,planGwSave} from '../src/lib/gw-plan.ts';

const rows=(o:Record<string,boolean>)=>Object.entries(o).map(([label,on])=>({label,on}));

test('summary counts the real per-row state and names what is not connected',()=>{
  assert.equal(gwSummary(rows({'Google Drive':false,'Gmail + Calendar':true,'Sheets':true})),'2 of 3 Google products connected. Not connected: Google Drive.');
  assert.equal(gwSummary(rows({'Google Drive':true,'Sheets':true})),'2 of 2 Google products connected.');
  assert.equal(gwSummary(rows({'Google Drive':false,'Sheets':false})),'0 of 2 Google products connected. Not connected: Google Drive, Sheets.');
  assert.equal(gwSummary([]),'No Google product is listed yet.');
});

test('a SAVE that ticks Drive and another row asks Google ONCE, with drive in the same request',()=>{
  const plan=planGwSave({dDrive:true,driveConnected:false,products:[{id:'sheets',connected:false,level:null}],draft:{sheets:{on:true,level:'write'}}});
  assert.equal(plan.driveConnect,true);
  assert.deepEqual(plan.productConnects,[{product:'sheets',level:'write'}]);
  assert.deepEqual(plan.consent,[{product:'sheets',level:'write'},{product:'drive',level:'write'}]);
});

test('ticking all seven rows is still exactly one consent request',()=>{
  const products=['sheets','docs','tasks','analytics','youtube'].map((id)=>({id,connected:false,level:null as null}));
  products.unshift({id:'gmailcal',connected:false,level:null as null});
  const draft:Record<string,{on:boolean;level:'read'|'write'}>=Object.fromEntries(products.map((p)=>[p.id,{on:true,level:'write' as const}]));
  const plan=planGwSave({dDrive:true,driveConnected:false,products,draft});
  assert.equal(plan.consent.length,7);
  assert.equal(plan.consent.filter((x)=>x.product==='drive').length,1);
});

test('a Drive-only SAVE asks Google once, with just Drive in the request',()=>{
  const plan=planGwSave({dDrive:true,driveConnected:false,products:[{id:'sheets',connected:true,level:'read'}],draft:{}});
  assert.equal(plan.driveConnect,true);
  assert.equal(plan.productConnects.length,0);
  assert.deepEqual(plan.consent,[{product:'drive',level:'write'}]);
});

test('switch-offs are planned first and never sit behind a consent',()=>{
  const plan=planGwSave({dDrive:false,driveConnected:true,products:[{id:'docs',connected:true,level:'write'},{id:'tasks',connected:false,level:null}],draft:{docs:{on:false,level:'write'},tasks:{on:true,level:'read'}}});
  assert.equal(plan.driveDisconnect,true);
  assert.deepEqual(plan.productDisconnects,['docs']);
  assert.deepEqual(plan.productConnects,[{product:'tasks',level:'read'}]);
  assert.deepEqual(plan.consent,[{product:'tasks',level:'read'}]);
});

test('an already-connected Drive is never re-consented and untouched rows are applied',()=>{
  const plan=planGwSave({dDrive:true,driveConnected:true,products:[{id:'sheets',connected:true,level:'read'}],draft:{sheets:null}});
  assert.equal(plan.driveConnect,false);
  assert.equal(plan.driveDisconnect,false);
  assert.deepEqual(plan.appliedProducts,['sheets']);
});

test('a level raise asks for that row only',()=>{
  const plan=planGwSave({dDrive:null,driveConnected:false,products:[{id:'gmailcal',connected:true,level:'read'},{id:'docs',connected:true,level:'read'}],draft:{gmailcal:{on:true,level:'write'}}});
  assert.deepEqual(plan.productConnects,[{product:'gmailcal',level:'write'}]);
  assert.deepEqual(plan.consent,[{product:'gmailcal',level:'write'}]);
});
