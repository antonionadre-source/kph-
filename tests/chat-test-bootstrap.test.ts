import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAT_BOOTSTRAP_PROJECT as projectId,CHAT_BOOTSTRAP_USERS,validateChatBootstrapAccount,validateChatBootstrapUser,validateChatBootstrapLogins,chatBootstrapCustomerProfile,seedChatBootstrapCustomerProfile,checkChatBootstrapLogins,runChatTestBootstrap} from '../scripts/chat-test-bootstrap.ts';

const owner={uid:'owner-fixture',email:CHAT_BOOTSTRAP_USERS.owner,emailVerified:true,disabled:false};
const customer={uid:'customer-fixture',email:CHAT_BOOTSTRAP_USERS.customer,emailVerified:true,disabled:false};
const key={type:'service_account',project_id:projectId,client_email:'fixture@'+projectId+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC TEST ONLY'};
const logins=()=>({projectId,users:[{...owner,password:'SYNTHETIC owner fixture password'},{...customer,password:'SYNTHETIC customer fixture password'}]});
const web={projectId,authDomain:projectId+'.firebaseapp.com',apiKey:'AIza'+'x'.repeat(35),appId:'1:1234567890:web:fixture'};

test('bootstrap requires the exact isolated project and preserves verified owner/customer roles',()=>{
  assert.equal(validateChatBootstrapAccount(key),key);
  for(const invalid of[{...key,project_id:'vivid-kite-477020-h6'},{...key,client_email:'foreign@other.iam.gserviceaccount.com'},{...key,private_key:''}])assert.throws(()=>validateChatBootstrapAccount(invalid));
  assert.equal(validateChatBootstrapUser(owner,'owner').admin,true);
  assert.equal(validateChatBootstrapUser(customer,'customer').admin,false);
  for(const invalid of[{...customer,email:owner.email},{...customer,disabled:true},{...customer,uid:'bad/uid'},{...customer,customClaims:{admin:true}}])assert.throws(()=>validateChatBootstrapUser(invalid,'customer'));
  assert.throws(()=>chatBootstrapCustomerProfile({...customer,emailVerified:false}),{code:'TEST_EMAIL_VERIFICATION_REQUIRED'});
});

test('private login file accepts only the two fixed accounts and never accepts a different project',()=>{
  const normalized=validateChatBootstrapLogins(logins());
  assert.equal(normalized.accounts.owner.uid,owner.uid);assert.equal(normalized.accounts.customer.uid,customer.uid);
  assert.equal(validateChatBootstrapLogins(normalized),normalized);
  for(const invalid of[{...logins(),projectId:'vivid-kite-477020-h6'},{...logins(),users:[logins().users[0]]},{...logins(),users:[logins().users[0],logins().users[0]]},{...normalized,accounts:{other:normalized.accounts.owner}},{...normalized,accounts:{owner:{...normalized.accounts.owner,password:'short'}}}])assert.throws(()=>validateChatBootstrapLogins(invalid));
});

test('profile seeding is exact TEST create-only, requires verification and never overwrites an existing profile',async()=>{
  let previous:any=null,created:any=null;
  const ref={};const db={projectId,databaseId:'(default)',collection:(name:string)=>{assert.equal(name,'kraken_dashboard_profiles');return{doc:(uid:string)=>{assert.equal(uid,customer.uid);return ref;}};},runTransaction:async(work:any)=>work({get:async()=>({data:()=>previous}),create:(target:any,row:any)=>{assert.equal(target,ref);created=row;}})};
  assert.deepEqual(await seedChatBootstrapCustomerProfile(db,customer),{created:true,uid:customer.uid});
  assert.deepEqual(created,{id:customer.uid,email:customer.email,name:'Cliente Kraken TEST',phone:'',locale:'es',isTest:true,revision:1});
  previous={...created,name:'Existing TEST profile'};created=null;
  assert.deepEqual(await seedChatBootstrapCustomerProfile(db,customer),{created:false,uid:customer.uid});assert.equal(created,null);
  previous={...previous,isTest:false};await assert.rejects(seedChatBootstrapCustomerProfile(db,customer),{code:'UNEXPECTED_EXISTING_PROFILE'});
  await assert.rejects(seedChatBootstrapCustomerProfile({...db,projectId:'vivid-kite-477020-h6'},customer),{code:'TEST_DATABASE_REQUIRED'});
  await assert.rejects(seedChatBootstrapCustomerProfile(db,{...customer,emailVerified:false}),{code:'TEST_EMAIL_VERIFICATION_REQUIRED'});
});

test('real-login check binds current UID, verified email, audience and revocation without returning credentials',async()=>{
  const requests:any[]=[],verified:any[]=[];
  const fetcher=async(url:any,options:any)=>{requests.push([url,options]);const body=JSON.parse(options.body),person=body.email===owner.email?owner:customer;return new Response(JSON.stringify({idToken:person.uid+'-synthetic-token',localId:person.uid}),{status:200});};
  const auth={verifyIdToken:async(token:string,revoked:boolean)=>{verified.push([token,revoked]);const person=token.startsWith(owner.uid)?owner:customer;return{uid:person.uid,aud:projectId,email:person.email,email_verified:true};}};
  const tokens=await checkChatBootstrapLogins({auth,users:{owner,customer},logins:logins(),web,fetcher:fetcher as any});
  assert.deepEqual(Object.keys(tokens),['customer','owner']);assert.equal(verified.length,2);assert.ok(verified.every(row=>row[1]===true));
  assert.ok(requests.every(([url,options])=>url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=')&&options.redirect==='error'));
  await assert.rejects(checkChatBootstrapLogins({auth:{verifyIdToken:async()=>({uid:customer.uid,aud:'vivid-kite-477020-h6',email:customer.email,email_verified:true})},users:{owner,customer},logins:logins(),web,fetcher:fetcher as any}),{code:'TEST_TOKEN_PROJECT_MISMATCH'});
  const before=requests.length;await assert.rejects(checkChatBootstrapLogins({auth,users:{owner,customer:{...customer,emailVerified:false}},logins:logins(),web,fetcher:fetcher as any}),{code:'TEST_VERIFIED_LOGIN_REQUIRED'});assert.equal(requests.length,before);
});

test('help and rejected TEST modes perform no external initialization',async()=>{
  assert.equal((await runChatTestBootstrap(['--help'],{})).projectId,projectId);
  await assert.rejects(runChatTestBootstrap([], {FIRESTORE_EMULATOR_HOST:'localhost:8189'}),{code:'REAL_TEST_CLOUD_REQUIRED'});
  await assert.rejects(runChatTestBootstrap(['--unknown'],{}),{code:'UNKNOWN_BOOTSTRAP_ARGUMENT'});
  await assert.rejects(runChatTestBootstrap([],{}),{code:'TEST_SERVICE_ACCOUNT_REQUIRED'});
});
