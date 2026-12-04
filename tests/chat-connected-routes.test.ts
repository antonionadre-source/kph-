import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import type {Server} from 'node:http';
import {createConnectedChatTestHandlers} from '../server/chat-test-runtime.ts';
import {createConnectedChatMailRoutes,CHAT_TEST_MAIL_WEBHOOK,CHAT_TEST_MAIL_MAINTENANCE} from '../server/chat-connected-routes.ts';

const project='kraken-chat-test',secret='TEST-cron-secret-'+ 'x'.repeat(40),webhookSecret='whsec_'+Buffer.from('TEST-webhook-secret-no-provider-credential').toString('base64');
const configEnv=():NodeJS.ProcessEnv=>({KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_EMAIL_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:project,BOOKING_FIREBASE_PROJECT_ID:project,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:'https://kraken-chat-test-preview.vercel.app',APP_URL:'https://kraken-chat-test-preview.vercel.app',PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'capture-unit-test-secret-'+ 'x'.repeat(40),FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:project,client_email:`chat-server@${project}.iam.gserviceaccount.com`,private_key:'-----BEGIN PRIVATE KEY-----\nUNIT TEST ONLY\n-----END PRIVATE KEY-----'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify(['antonionadre2@gmail.com','antonionadre2+kraken-chat-test@gmail.com']),KRAKEN_CHAT_TEST_CRON_SECRET:secret,KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET:webhookSecret});
function sign(raw:string){const id='msg_'+crypto.randomUUID(),stamp=String(Math.floor(Date.now()/1000)),signature=crypto.createHmac('sha256',Buffer.from(webhookSecret.slice(6),'base64')).update(id+'.'+stamp+'.'+raw).digest('base64');return{'svix-id':id,'svix-timestamp':stamp,'svix-signature':'v1,'+signature};}
async function fixture({env=configEnv(),privateFailure=false}:{env?:NodeJS.ProcessEnv;privateFailure?:boolean}={}){
  const calls={booking:0,mail:0,webhook:0,maintenance:0,old:0,raw:[] as Buffer[]};
  const db={projectId:project,databaseId:'(default)',collection:()=>({})};
  const chatTest=createConnectedChatTestHandlers({env,getBookingRuntime:async()=>{calls.booking++;if(privateFailure)throw Error('PRIVATE-service-account-secret-must-not-leak');return{service:{},db,mode:'test',origin:env.APP_URL,secret:env.BOOKING_TOKEN_SECRET};},getFirebaseAuth:async()=>({verifyIdToken:async()=>{throw Error('No end-user token belongs on these endpoints');},getUser:async()=>{throw Error('No Auth lookup expected');}})});
  const routes=createConnectedChatMailRoutes({env,chatTest,createMailRuntime:()=>{calls.mail++;return{
    webhook:async(req,res)=>{calls.webhook++;assert.ok(Buffer.isBuffer(req.body));calls.raw.push(Buffer.from(req.body));return res.json({received:true});},
    maintenance:async(_req,res)=>{calls.maintenance++;return res.json({sent:0,mode:'connected-test-resend'});},
  };}});
  const app=express();routes.mountEarly(app);
  app.use(express.json());app.use(chatTest.middleware);
  app.use((_req,res)=>{calls.old++;res.status(404).json({legacy:true});});
  const server=await new Promise<Server>(resolve=>{const instance=app.listen(0,'127.0.0.1',()=>resolve(instance));});
  const origin='http://127.0.0.1:'+(server.address() as any).port;
  return{calls,routes,origin,async close(){await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}};
}

test('disabled TEST mail registers no routes and never initializes chat, booking or mail for HTTP requests',async()=>{
  const f=await fixture({env:{}});try{
    assert.equal(f.routes.enabled,false);
    for(const endpoint of[CHAT_TEST_MAIL_WEBHOOK,CHAT_TEST_MAIL_MAINTENANCE]){
      const response=await fetch(f.origin+endpoint,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
      assert.equal(response.status,404);assert.deepEqual(await response.json(),{legacy:true});
    }
    assert.deepEqual({booking:f.calls.booking,mail:f.calls.mail,webhook:f.calls.webhook,maintenance:f.calls.maintenance,old:f.calls.old},{booking:0,mail:0,webhook:0,maintenance:0,old:2});
  }finally{await f.close();}
});
test('unauthorized maintenance and invalid signatures fail before any provider/runtime initialization',async()=>{
  const f=await fixture();try{
    for(const method of['GET','POST']){
      const response=await fetch(f.origin+CHAT_TEST_MAIL_MAINTENANCE,{method,headers:{Authorization:'Bearer wrong'}});assert.equal(response.status,401);assert.deepEqual(await response.json(),{error:{code:'UNAUTHORIZED'}});
    }
    const response=await fetch(f.origin+CHAT_TEST_MAIL_WEBHOOK,{method:'POST',headers:{'content-type':'application/json','svix-id':'test-unauthorized'},body:'{}'});assert.equal(response.status,401);assert.deepEqual(await response.json(),{error:{code:'INVALID_SIGNATURE'}});
    assert.equal(f.calls.booking,0);assert.equal(f.calls.mail,0);assert.equal(f.calls.old,0);
  }finally{await f.close();}
});
test('the connected public capability exposes no credentials or mail access and needs no provider initialization',async()=>{
  const f=await fixture();try{
    const response=await fetch(f.origin+'/api/kraken-dashboard/chat/config');assert.equal(response.status,200);const data=await response.json();assert.deepEqual(data,{data:{enabled:true,environment:'connected-test',projectId:project,databaseId:'(default)',origin:configEnv().APP_URL}});assert.equal(f.calls.booking,0);assert.equal(f.calls.mail,0);
    assert.equal(JSON.stringify(data).includes('PRIVATE KEY'),false);assert.equal(JSON.stringify(data).includes('allowedEmails'),false);
  }finally{await f.close();}
});
test('a signed webhook preserves exact raw UTF-8 bytes before JSON/chat guards; authorized runner shares lazy runtime',async()=>{
  const f=await fixture();try{
    const body='{ "type" : "email.received", "data": {"text":"Grüezi 👋  \\n"} }';
    const response=await fetch(f.origin+CHAT_TEST_MAIL_WEBHOOK,{method:'POST',headers:{'content-type':'application/json',...sign(body)},body});assert.equal(response.status,200);assert.deepEqual(await response.json(),{received:true});assert.equal(f.calls.raw[0].toString('utf8'),body);
    const run=await fetch(f.origin+CHAT_TEST_MAIL_MAINTENANCE,{method:'POST',headers:{Authorization:'Bearer '+secret}});assert.equal(run.status,200);assert.equal((await run.json()).mode,'connected-test-resend');
    assert.equal(f.calls.booking,1);assert.equal(f.calls.mail,1);assert.equal(f.calls.webhook,1);assert.equal(f.calls.maintenance,1);assert.equal(f.calls.old,0);assert.equal(response.headers.get('cache-control'),'private, no-store');
  }finally{await f.close();}
});
test('TEST webhook raw size errors stay private JSON and never initialize a runtime',async()=>{
  const f=await fixture();try{
    const body=JSON.stringify({type:'email.received',padding:'x'.repeat(33000)}),response=await fetch(f.origin+CHAT_TEST_MAIL_WEBHOOK,{method:'POST',headers:{'content-type':'application/json',...sign(body)},body});assert.equal(response.status,413);assert.deepEqual(await response.json(),{error:{code:'BODY_TOO_LARGE'}});assert.equal(f.calls.booking,0);assert.equal(f.calls.mail,0);
  }finally{await f.close();}
});
test('an authenticated request with unavailable TEST initialization returns stable 503 without private diagnostics',async()=>{
  const f=await fixture({privateFailure:true});try{
    const response=await fetch(f.origin+CHAT_TEST_MAIL_MAINTENANCE,{headers:{Authorization:'Bearer '+secret}});assert.equal(response.status,503);const text=await response.text();assert.equal(text,'{"error":{"code":"CHAT_TEST_EMAIL_UNAVAILABLE"}}');assert.equal(text.includes('PRIVATE'),false);assert.equal(f.calls.booking,1);assert.equal(f.calls.mail,0);
  }finally{await f.close();}
});
