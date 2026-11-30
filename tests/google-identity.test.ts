import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkGoogleClaims, newGoogleLoginChallenge, consumeGoogleLoginChallenge, verifyClosedGoogleIdentity} from '../api/_lib/google-identity.ts';
const claims:any={iss:'https://accounts.google.com',aud:'our-client',azp:'our-client',sub:'1234567890',iat:1000,exp:2000,email:'synthetic@gmail.com',email_verified:true,nonce:'expected-nonce'};
const expectation={clientId:'our-client',nonce:'expected-nonce'};
test('Google additional claims check accepts only intended identity envelope',()=>{
 assert.doesNotThrow(()=>checkGoogleClaims(claims,expectation,1500));
 for(const bad of [{iss:'https://evil.invalid'},{aud:'other-client'},{azp:'other-client'},{sub:''},{email_verified:false},{nonce:'wrong-nonce'},{exp:1400},{iat:1700}])assert.throws(()=>checkGoogleClaims({...claims,...bad},expectation,1500));
});
test('unsigned or malformed ID token never creates owner context',async()=>{
 await assert.rejects(verifyClosedGoogleIdentity('not-a-google-jwt','nonce','S1',{clientId:'our-client',enrolled:[]}));
});
function database(){const rows:any[]=[];return {rows,collection:()=>({async insertOne(d:any){rows.push(d);},async findOneAndDelete(q:any){const i=rows.findIndex(r=>Object.entries(q).every(([k,v]:any)=>v&&typeof v==='object'?'$gt' in v&&r[k]>v.$gt:r[k]===v));return i<0?null:rows.splice(i,1)[0];}})};}
test('login challenges are browser-bound, client-bound, atomic and secret-hashed',async()=>{
 const db=database(),a=await newGoogleLoginChallenge(db,'client',1000),b=await newGoogleLoginChallenge(db,'client',1000);
 const stored=JSON.stringify(db.rows);assert(!stored.includes(a.state));assert(!stored.includes(a.nonce));assert(!stored.includes(a.browserBinding));
 await assert.rejects(consumeGoogleLoginChallenge(db,{...a,browserBinding:b.browserBinding},'client',1100));
 await assert.rejects(consumeGoogleLoginChallenge(db,a,'other-client',1100));
 await consumeGoogleLoginChallenge(db,a,'client',1100);
 await assert.rejects(consumeGoogleLoginChallenge(db,a,'client',1100));
 await consumeGoogleLoginChallenge(db,b,'client',1100);
});
test('expired challenges and arbitrary short state rejected',async()=>{
 const db=database(),a=await newGoogleLoginChallenge(db,'client',1000);
 await assert.rejects(consumeGoogleLoginChallenge(db,a,'client',302000));
 await assert.rejects(consumeGoogleLoginChallenge(db,{...a,state:'short'},'client',1100));
});
