import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import crypto from 'node:crypto';
import type {Server} from 'node:http';
import {createChatTestSchedulerVerifier,createChatMaintenanceRoutes,verifyChatTestRunnerHeaders,CHAT_TEST_MAINTENANCE} from '../server/chat-maintenance.ts';
import {readChatCloudTestServerConfig} from '../server/chat-test-config.ts';

const now=1796340000000,origin='https://kpfm-chat-test-20261203.vercel.app',audience=origin+CHAT_TEST_MAINTENANCE;
const email='kraken-chat-test-runner@kraken-chat-test.iam.gserviceaccount.com',token='a.b.c';
const claims=()=>({iss:'https://accounts.google.com',aud:audience,sub:'123456789012345678901',email,email_verified:true,iat:now/1000,exp:now/1000+3600});
const environment=()=>({KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:'kraken-chat-test',BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test',KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:origin,APP_URL:origin,PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'x'.repeat(43),FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'kraken-chat-test',client_email:'server@kraken-chat-test.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----unit'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:'["antonionadre2@gmail.com"]',KRAKEN_CHAT_TEST_SCHEDULER_ENABLED:'true',KRAKEN_CHAT_TEST_SCHEDULER_AUDIENCE:audience,KRAKEN_CHAT_TEST_SCHEDULER_EMAIL:email});

test('scheduler verifies signed Google claims, fixed identity, audience, freshness and verified email',async()=>{
  const valid=createChatTestSchedulerVerifier(async()=>claims(),()=>now);assert.equal(await valid('Bearer '+token,audience),true);
  for(const change of[{email:'other@kraken-chat-test.iam.gserviceaccount.com'},{email_verified:false},{aud:origin},{aud:[audience]},{iss:'https://attacker.test'},{sub:'user'},{iat:now/1000-3601},{exp:now/1000},{iat:now/1000+61},{exp:now/1000+7200}]){
    const check=createChatTestSchedulerVerifier(async()=>({...claims(),...change}),()=>now);assert.equal(await check('Bearer '+token,audience),false,JSON.stringify(change));
  }
  for(const value of[undefined,'Bearer secret','Bearer '+ 'a'.repeat(9000)+'.b.c','bearer '+token])assert.equal(await valid(value,audience),false);
  assert.equal(await createChatTestSchedulerVerifier(async()=>{throw Error('provider secret');},()=>now)('Bearer '+token,audience),false);
});
test('permanent TEST runner fails closed before queue initialization and isolates channel failures',async()=>{
  const env=environment(),config=readChatCloudTestServerConfig(env),calls={email:0,whatsapp:0,media:0},app=express();
  createChatMaintenanceRoutes({config,env,clock:()=>now,verify:async t=>t===token?claims():null,runEmail:async()=>{calls.email++;throw Error('PRIVATE-key');},runWhatsApp:async()=>{calls.whatsapp++;},runMedia:async()=>{calls.media++;}}).mountEarly(app);
  const server=await new Promise<Server>(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));}),url='http://127.0.0.1:'+(server.address() as any).port+CHAT_TEST_MAINTENANCE;
  try{
    assert.equal((await fetch(url,{method:'POST'})).status,401);assert.deepEqual(calls,{email:0,whatsapp:0,media:0});
    assert.equal((await fetch(url,{headers:{Authorization:'Bearer '+token}})).status,405);assert.deepEqual(calls,{email:0,whatsapp:0,media:0});
    const result=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token}});assert.equal(result.status,503);assert.deepEqual(await result.json(),{data:{environment:'connected-test',email:'failed',whatsapp:'ok',media:'ok'}});assert.deepEqual(calls,{email:1,whatsapp:1,media:1});assert.equal(result.headers.get('cache-control'),'private, no-store');
  }finally{await new Promise<void>(r=>server.close(()=>r()));}
});
test('scheduler cannot be enabled against an unbranded or mismatched configuration',()=>{
  const env=environment(),config=readChatCloudTestServerConfig(env);
  assert.equal(createChatMaintenanceRoutes({config:null,env}).enabled,false);
  assert.equal(createChatMaintenanceRoutes({config:{...config!},env}).enabled,false);
  for(const key of['KRAKEN_CHAT_TEST_SCHEDULER_EMAIL','KRAKEN_CHAT_TEST_SCHEDULER_AUDIENCE'])assert.throws(()=>createChatMaintenanceRoutes({config,env:{...env,[key]:'wrong'}}),/CONFIGURATION_REQUIRED/);
});
test('free runner signatures bind method, destination, nonce and a sixty-second window',()=>{
  const secret='s'.repeat(43),timestamp=String(now/1000),nonce=crypto.randomUUID(),signature=crypto.createHmac('sha256',secret).update('POST\n'+CHAT_TEST_MAINTENANCE+'\n'+timestamp+'\n'+nonce).digest('hex'),input={timestamp,nonce,signature};
  assert.equal(verifyChatTestRunnerHeaders(input,secret,now),true);
  for(const change of[{timestamp:String(now/1000-61)},{nonce:crypto.randomUUID()},{signature:'0'.repeat(64)},{timestamp:'bad'},{signature:signature+'0'}])assert.equal(verifyChatTestRunnerHeaders({...input,...change},secret,now),false);
  assert.equal(verifyChatTestRunnerHeaders(input,'other'.repeat(11),now),false);
});
test('free runner rejects invalid signatures before state access and blocks signed replays before queues',async()=>{
  const secret='s'.repeat(43),env={...environment(),KRAKEN_CHAT_TEST_SCHEDULER_PROVIDER:'cloudflare',KRAKEN_CHAT_TEST_RUNNER_SECRET:secret},config=readChatCloudTestServerConfig(env),seen=new Set<string>(),calls={claims:0,queue:0,finished:0},app=express();
  createChatMaintenanceRoutes({env,config,clock:()=>now,claimInvocation:async nonce=>{calls.claims++;if(seen.has(nonce))return false;seen.add(nonce);return true;},runEmail:async()=>{calls.queue++;},finishInvocation:async(nonce,summary)=>{assert.ok(seen.has(nonce));assert.deepEqual(summary,{email:'ok',whatsapp:'disabled',media:'disabled'});calls.finished++;}}).mountEarly(app);
  const server=await new Promise<Server>(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));}),url='http://127.0.0.1:'+(server.address() as any).port+CHAT_TEST_MAINTENANCE;
  const timestamp=String(now/1000),nonce=crypto.randomUUID(),signature=crypto.createHmac('sha256',secret).update('POST\n'+CHAT_TEST_MAINTENANCE+'\n'+timestamp+'\n'+nonce).digest('hex'),headers={'X-Kraken-Runner-Timestamp':timestamp,'X-Kraken-Runner-Nonce':nonce,'X-Kraken-Runner-Signature':signature};
  try{assert.equal((await fetch(url,{method:'POST',headers:{...headers,'X-Kraken-Runner-Signature':'a'.repeat(64)}})).status,401);assert.deepEqual(calls,{claims:0,queue:0,finished:0});
    assert.equal((await fetch(url,{method:'POST',headers})).status,200);assert.deepEqual(calls,{claims:1,queue:1,finished:1});
    assert.equal((await fetch(url,{method:'POST',headers})).status,409);assert.deepEqual(calls,{claims:2,queue:1,finished:1});
  }finally{await new Promise<void>(r=>server.close(()=>r()));}
});
