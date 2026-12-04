import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardHandler} from '../server/dashboard.ts';

const privateDetail='PRIVATE_PROVIDER_DETAIL account@example.test project/billing/secret';
type Phase='runtime'|'auth'|'verify'|'load'|'write';
function fixture(code:unknown,phase:Phase='load',verified=true){
 const calls={runtime:0,auth:0,verify:0,load:0,write:0},logs:unknown[]=[];
 const fail=()=>{throw Object.assign(new Error(privateDetail),{code,stack:privateDetail});};
 const runtime={origin:'https://kraken.example',store:{consumeRate:async()=>true},dashboard:{load:async()=>{calls.load++;return fail();},profile:async()=>{calls.write++;return fail();}}};
 const handler=createDashboardHandler({getRuntime:async()=>{calls.runtime++;return phase==='runtime'?fail():runtime;},getAuth:async()=>{calls.auth++;if(phase==='auth')fail();return{verifyIdToken:async(_token:string,revoked:boolean)=>{calls.verify++;assert.equal(revoked,true);if(phase==='verify')fail();return{uid:'syntheticOwner',email:'antonionadre2@gmail.com',email_verified:verified};}};},validCapture:()=>true});
 async function invoke(){
  const headers:Record<string,string>={authorization:'Bearer synthetic.firebase.token.long-enough',origin:'https://kraken.example','content-type':'application/json','idempotency-key':'synthetic-quota-check'};
  const response:any={statusCode:200,headers:{},set(values:any){Object.assign(this.headers,values);return this;},status(value:number){this.statusCode=value;return this;},json(value:any){this.body=value;return this;}};
  const original=console.error;console.error=(...args)=>{logs.push(args);};
  try{await handler({path:'/api/kraken-dashboard/'+(phase==='write'?'profile':'dashboard'),method:phase==='write'?'PATCH':'GET',body:phase==='write'?{input:{name:'Synthetic owner',phone:'',locale:'es'}}:{},get:(name:string)=>headers[name.toLowerCase()],is:()=>true} as any,response,()=>{throw Error('Unexpected fallthrough');});}finally{console.error=original;}
  return response;
 }
 return{invoke,calls,logs};
}

test('trusted Firestore quota codes during a data load return an explicit private 503 without retrying or data',async()=>{
 for(const code of[8,'8','firestore/resource-exhausted']){
  const f=fixture(code),response=await f.invoke();
  assert.equal(response.statusCode,503);assert.equal(response.body.error.code,'DATA_SERVICE_QUOTA_EXCEEDED');
  assert.equal(response.headers['Cache-Control'],'private, no-store');assert.equal(response.headers['X-Robots-Tag'],'noindex, nofollow');
  assert.deepEqual(response.body.error.fields,{});assert.equal(Object.hasOwn(response.body,'data'),false);
  assert.deepEqual(f.calls,{runtime:1,auth:1,verify:1,load:1,write:0},'a failed read has one attempt and never initiates a write');
  assert.deepEqual(f.logs,[['[dashboard:unavailable]',{phase:'load',errorCode:'firestore/resource-exhausted'}]]);
  assert.doesNotMatch(JSON.stringify(response.body)+JSON.stringify(f.logs),/PRIVATE_PROVIDER_DETAIL|account@example|billing|secret|stack/);
 }
});

test('a numeric quota code outside data reads retains infrastructure failure behavior',async()=>{
 for(const phase of['runtime','auth','verify','write'] as const)for(const code of[8,'8','firestore/resource-exhausted']){
  const f=fixture(code,phase),response=await f.invoke();
  assert.equal(response.statusCode,503,phase);assert.equal(response.body.error.code,'DASHBOARD_UNAVAILABLE',phase);
  assert.equal(Object.hasOwn(response.body,'data'),false);assert.ok(f.calls.load<=1);assert.ok(f.calls.write<=1);
  assert.doesNotMatch(JSON.stringify(response.body)+JSON.stringify(f.logs),/PRIVATE_PROVIDER_DETAIL|account@example|billing|secret|stack/);
 }
});

test('other datastore failures are not misclassified as exhausted quota',async()=>{
 for(const code of[7,9,14,'08','resource-exhausted PRIVATE_PROVIDER_DETAIL',null,undefined]){
  const f=fixture(code),response=await f.invoke();assert.equal(response.statusCode,503);assert.equal(response.body.error.code,'DASHBOARD_UNAVAILABLE');
  assert.equal(f.calls.load,1);assert.equal(f.calls.write,0);assert.doesNotMatch(JSON.stringify(response.body)+JSON.stringify(f.logs),/PRIVATE_PROVIDER_DETAIL|account@example|billing|secret|stack/);
 }
});

test('token failures and unverified identities still stop before data reads with their original status',async()=>{
 const expired=fixture('auth/id-token-expired','verify'),expiredResponse=await expired.invoke();
 assert.equal(expiredResponse.statusCode,401);assert.equal(expiredResponse.body.error.code,'SESSION_REQUIRED');assert.equal(expired.calls.load,0);assert.equal(expired.calls.write,0);assert.deepEqual(expired.logs,[]);
 const unverified=fixture(8,'load',false),unverifiedResponse=await unverified.invoke();
 assert.equal(unverifiedResponse.statusCode,403);assert.equal(unverifiedResponse.body.error.code,'EMAIL_VERIFICATION_REQUIRED');assert.equal(unverified.calls.load,0);assert.equal(unverified.calls.write,0);assert.deepEqual(unverified.logs,[]);
});
