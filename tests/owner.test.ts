import {test} from 'node:test';
import assert from 'node:assert/strict';
import {closedEnrollmentContext, ownerStore, scopedKey, startOwnerOAuth, consumeOwnerOAuth} from '../api/_lib/owner.ts';
const rows = [{issuer:'https://identity.example.invalid',subject:'sub-A',ownerId:'A',workspaceId:'WA'},{issuer:'https://identity.example.invalid',subject:'sub-B',ownerId:'B',workspaceId:'WB'}];
const context = (i=0,s='S1') => closedEnrollmentContext({issuer:rows[i].issuer,subject:rows[i].subject,sessionId:s},rows);
// Isolated test database, never connects to MongoDB or external services.
function database(){
 const cols=new Map<string,any[]>();
 const match=(d:any,q:any)=>Object.entries(q).every(([k,v]:any)=>v && typeof v==='object' && '$gt' in v ? d[k]>v.$gt : d[k]===v);
 return {collection(name:string){if(!cols.has(name))cols.set(name,[]); const all=cols.get(name)!;
 return {async insertOne(d:any){if(all.some(x=>x._id===d._id))throw Error('duplicate');all.push(structuredClone(d));},
 async findOne(q:any){return all.find(d=>match(d,q))??null;},
 find(q:any){let n=100;return {limit(x:number){n=x;return this;},async toArray(){return all.filter(d=>match(d,q)).slice(0,n);}};},
 async updateOne(q:any,u:any){const d=all.find(x=>match(x,q));if(d)Object.assign(d,u.$set);return {modifiedCount:d?1:0};},
 async deleteOne(q:any){const i=all.findIndex(x=>match(x,q));if(i>=0)all.splice(i,1);},
 async findOneAndDelete(q:any){const i=all.findIndex(x=>match(x,q));return i<0?null:all.splice(i,1)[0];}};
 }};
}
const attempt={provider:'google',redirectUri:'https://app.example.invalid/oauth/google',scopes:['calendar.read','mail.read'],verifierHandle:'fake-verifier-handle'};
const redirects=[attempt.redirectUri];
test('closed enrollment requires exact issuer+subject, not email or arbitrary input',()=>{
 assert.throws(()=>closedEnrollmentContext({issuer:'https://evil.invalid',subject:'sub-A',sessionId:'S1'},rows));
 assert.throws(()=>closedEnrollmentContext({issuer:rows[0].issuer,subject:'new-user',sessionId:'S1'},rows));
 assert.throws(()=>scopedKey({ownerId:'A',workspaceId:'WA',sessionId:'S1'},'x'));
 assert.equal(context().ownerId,'A');assert(Object.isFrozen(context()));
});
test('identical logical ids remain isolated across get/list/patch/delete',async()=>{
 const db=database(),a=ownerStore(db,context(),'connections'),b=ownerStore(db,context(1),'connections');
 await a.insert('same',{value:'A'});await b.insert('same',{value:'B'});
 assert.equal((await a.get('same')).value,'A');assert.equal((await b.get('same')).value,'B');
 assert.equal((await a.list()).length,1);await a.patch('same',{value:'A2'});assert.equal((await b.get('same')).value,'B');
 await a.remove('same');assert.equal(await a.get('same'),null);assert.equal((await b.get('same')).value,'B');
});
test('store refuses ownership/operator override, unsafe ids, collections and unbounded limits',()=>{
 const s=ownerStore(database(),context(),'jobs');
 for(const d of [{ownerId:'B'},{workspaceId:'WB'},{_id:'other'},{$set:{}},{'a.b':1},{resourceId:'bad'}])assert.throws(()=>s.insert('x',d));
 assert.throws(()=>s.get('x.y'));assert.throws(()=>s.list(101));assert.throws(()=>ownerStore(database(),context(),'sessions'));
});
test('OAuth redirects require exact server allow-list',async()=>{
 await assert.rejects(startOwnerOAuth(database(),context(),{...attempt,redirectUri:'https://evil.invalid/cb'},redirects));
});
test('parallel OAuth flows survive and state does not expose identity',async()=>{
 const db=database(),a=context(),b=context(1);const n1=await startOwnerOAuth(db,a,attempt,redirects,1000),n2=await startOwnerOAuth(db,b,attempt,redirects,1000);
 assert.equal(n1.length,43);assert.notEqual(n1,n2);
 assert.equal((await consumeOwnerOAuth(db,a,n1,'google',attempt.redirectUri,1001)).provider,'google');
 assert.equal((await consumeOwnerOAuth(db,b,n2,'google',attempt.redirectUri,1001)).provider,'google');
});
test('OAuth state binds owner, session, provider and redirect without consuming legitimate flow',async()=>{
 const db=database(),a=context(),n=await startOwnerOAuth(db,a,attempt,redirects,1000);
 await assert.rejects(consumeOwnerOAuth(db,context(1),n,'google',attempt.redirectUri,1001));
 await assert.rejects(consumeOwnerOAuth(db,context(0,'S2'),n,'google',attempt.redirectUri,1001));
 await assert.rejects(consumeOwnerOAuth(db,a,n,'github',attempt.redirectUri,1001));
 await assert.rejects(consumeOwnerOAuth(db,a,n,'google','https://evil.invalid',1001));
 await consumeOwnerOAuth(db,a,n,'google',attempt.redirectUri,1001);
 await assert.rejects(consumeOwnerOAuth(db,a,n,'google',attempt.redirectUri,1001));
});
test('OAuth expired and malformed states fail closed',async()=>{
 const db=database(),a=context(),n=await startOwnerOAuth(db,a,attempt,redirects,1000);
 await assert.rejects(consumeOwnerOAuth(db,a,n,'google',attempt.redirectUri,602000));
 await assert.rejects(consumeOwnerOAuth(db,a,'invalid','google',attempt.redirectUri,1001));
});
