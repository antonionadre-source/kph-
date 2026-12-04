import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {readChatCloudTestServerConfig} from '../server/chat-test-config.ts';
import {readChatWhatsAppTestPolicy} from '../server/chat-whatsapp-connected-policy.ts';
import {createGraphChatWhatsAppTestTransport,createChatConnectedWhatsAppRuntime} from '../server/chat-whatsapp-connected.ts';
import {CHAT_WHATSAPP_JOBS,CHAT_WHATSAPP_CONTROL,CHAT_WHATSAPP_RECEIPTS,CHAT_WHATSAPP_DELAY_MS,createChatWhatsAppService,enqueueChatWhatsAppNotification,whatsappNotificationJobForMessage,type ChatWhatsAppStore,type ChatWhatsAppTransaction} from '../server/chat-whatsapp.ts';
import {createChatWhatsAppStore} from '../server/chat-whatsapp-store.ts';
import {createConnectedChatWhatsAppRoutes,CHAT_TEST_WHATSAPP_MAINTENANCE,CHAT_TEST_WHATSAPP_WEBHOOK} from '../server/chat-whatsapp-routes.ts';

// These values are synthetic contract fixtures, not account credentials or a verified destination.
const start=Date.parse('2026-12-04T12:00:00Z'),ownerPhone='+41790000001',wamid='wamid.TEST_MESSAGE_1';
const appSecret='a'.repeat(32),accessToken='TEST_ONLY_NOT_A_REAL_META_TOKEN',primary='antonionadre2@gmail.com',alias='antonionadre2+kraken-chat-test@gmail.com';
const json=(value:any,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
function configuration(){
  const env:NodeJS.ProcessEnv={KRAKEN_CHAT_TEST_ENABLED:'true',VERCEL_ENV:'preview',KRAKEN_CHAT_TEST_PROJECT_ID:'kraken-chat-test',BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test',KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:'https://kpfm-chat-test-example.vercel.app',APP_URL:'https://kpfm-chat-test-example.vercel.app',PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'t'.repeat(32),FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'kraken-chat-test',client_email:'fixture@kraken-chat-test.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nTEST FIXTURE ONLY'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify([primary,alias])};
  const config=readChatCloudTestServerConfig(env)!;
  return{config,env:{...env,KRAKEN_CHAT_TEST_WHATSAPP_ENABLED:'true',KRAKEN_CHAT_TEST_WHATSAPP_OWNER_E164:ownerPhone,KRAKEN_CHAT_TEST_WHATSAPP_OWNER_VERIFIED_E164:ownerPhone,KRAKEN_CHAT_TEST_WHATSAPP_SENDER_IS_TEST:'true',KRAKEN_CHAT_TEST_WHATSAPP_PHONE_NUMBER_ID:'12345678901',KRAKEN_CHAT_TEST_WHATSAPP_WABA_ID:'98765432101',KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE:'kraken_chat_test_owner_unread',KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE_LANG:'es',KRAKEN_CHAT_TEST_WHATSAPP_GRAPH_VERSION:'v27.0',KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT:new Date(start).toISOString(),KRAKEN_CHAT_TEST_WHATSAPP_ACCESS_TOKEN:accessToken,KRAKEN_CHAT_TEST_WHATSAPP_APP_SECRET:appSecret,KRAKEN_CHAT_TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN:'v'.repeat(32),KRAKEN_CHAT_TEST_CRON_SECRET:'c'.repeat(32)}};
}
class Memory implements ChatWhatsAppStore {
  rows=new Map<string,any>();private tail=Promise.resolve();
  set(c:string,id:string,value:any){this.rows.set(c+'/'+id,structuredClone(value));}
  get=async(c:string,id:string)=>structuredClone(this.rows.get(c+'/'+id)||null);
  due=async(now:number,limit:number)=>[...this.rows].filter(([path,row])=>path.startsWith(CHAT_WHATSAPP_JOBS+'/')&&row.status==='queued'&&row.dueAt<=now).map(([,row])=>structuredClone(row)).sort((a,b)=>a.dueAt-b.dueAt).slice(0,limit);
  stale=async(before:number,limit:number)=>[...this.rows].filter(([path,row])=>path.startsWith(CHAT_WHATSAPP_JOBS+'/')&&row.status==='processing'&&row.claimedAt<=before).map(([,row])=>structuredClone(row)).slice(0,limit);
  async transact<T>(work:(tx:ChatWhatsAppTransaction)=>Promise<T>){
    const result=this.tail.then(async()=>{const writes:any[]=[];const value=await work({get:this.get,set:(...args)=>writes.push(args)});for(const[c,id,row]of writes)this.set(c,id,row);return value;});this.tail=result.then(()=>undefined,()=>undefined);return result;
  }
}
function fixture(send?:typeof fetch){
  let now=start,verified=true;const{config,env}=configuration(),policy=readChatWhatsAppTestPolicy(config,env,now)!,store=new Memory(),requests:any[]=[];
  const transport=createGraphChatWhatsAppTestTransport({policy,accessToken,fetcher:send||(async(url,options)=>{requests.push({url,options,body:JSON.parse(String(options?.body))});return json({messaging_product:'whatsapp',messages:[{id:wamid}],contacts:[{wa_id:ownerPhone.slice(1)}]});})});
  const service=createChatWhatsAppService({policy,store,transport,clock:()=>now,verifyOwner:async()=>verified});
  function append(uid='client-one',extra:any={}){
    const conversation=store.rows.get('kraken_chat_conversations/'+uid)||{id:uid,ownerUid:uid,isTest:true,adminReadSequence:0,lastSequence:0};
    const sequence=conversation.lastSequence+1;
    const message={id:`m_${sequence}`,conversationId:uid,ownerUid:uid,author:'customer' as const,sequence,createdAt:new Date(now).toISOString(),isTest:true as const,text:'PRIVATE CUSTOMER ADDRESS AND PHOTO CONTENT',...extra};
    store.set('kraken_chat_conversations',uid,{...conversation,lastSequence:sequence});store.set('kraken_chat_private',uid,{ownerUid:uid,email:alias,isTest:true});store.set('kraken_chat_conversations/'+uid+'/messages',message.id,message);
    const job=whatsappNotificationJobForMessage(message,policy);if(job)store.set(CHAT_WHATSAPP_JOBS,job.id,job);return{message,job};
  }
  return{config,env,policy,store,transport,service,requests,append,clock:()=>now,advance:(ms:number)=>{now+=ms;},setVerified:(v:boolean)=>{verified=v;}};
}
function event(status='delivered',extra:any={}){return{object:'whatsapp_business_account',entry:[{id:'98765432101',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:'12345678901'},statuses:[{id:wamid,status,recipient_id:ownerPhone.slice(1),timestamp:String(Math.floor((start+CHAT_WHATSAPP_DELAY_MS)/1000)),...extra}]}}]}]};}
function signed(value:any){const raw=Buffer.from(JSON.stringify(value));return{raw,signature:'sha256='+crypto.createHmac('sha256',appSecret).update(raw).digest('hex')};}

test('WhatsApp is disabled without explicit enablement and rejects unconfirmed phones or production capabilities',()=>{
  const{config,env}=configuration();assert.equal(readChatWhatsAppTestPolicy(null,{}),null);
  assert.equal(createChatConnectedWhatsAppRuntime({config,db:null as any,auth:null as any,env:{...env,KRAKEN_CHAT_TEST_WHATSAPP_ENABLED:'false'}}),null);
  for(const change of[{KRAKEN_CHAT_TEST_WHATSAPP_OWNER_VERIFIED_E164:''},{KRAKEN_CHAT_TEST_WHATSAPP_OWNER_E164:'770000001'},{KRAKEN_CHAT_TEST_WHATSAPP_SENDER_IS_TEST:'false'},{KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT:''},{KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT:new Date(start+1).toISOString()},{KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE:'ordinary_customer_template'},{VERCEL_ENV:'production'}])assert.throws(()=>readChatWhatsAppTestPolicy(config,{...env,...change},start),{code:'CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED'});
  assert.throws(()=>readChatWhatsAppTestPolicy({...config} as any,env,start),{code:'CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED'});
  assert.throws(()=>createChatWhatsAppStore({projectId:'vivid-kite-477020-h6',databaseId:'(default)'} as any,config),{code:'CHAT_TEST_DATABASE_MISMATCH'});
});
test('only newly appended TEST customer messages create a content-free independent job',()=>{
  const f=fixture(),{message,job}=f.append();assert.ok(job);assert.equal(job.dueAt,start+CHAT_WHATSAPP_DELAY_MS);
  for(const extra of[{author:'admin'},{author:'system'},{legacyMessageId:'old-message'},{createdAt:new Date(start-1).toISOString()}])assert.equal(whatsappNotificationJobForMessage({...message,...extra} as any,f.policy),null);
  assert.equal(whatsappNotificationJobForMessage(message,null),null);
  assert.throws(()=>whatsappNotificationJobForMessage({...message,isTest:false} as any,f.policy),{code:'CHAT_WHATSAPP_INVALID_MESSAGE'});
  assert.throws(()=>whatsappNotificationJobForMessage({...message,ownerUid:'another-customer'},f.policy),{code:'CHAT_WHATSAPP_INVALID_MESSAGE'});
  assert.doesNotMatch(JSON.stringify(job),/PRIVATE|text|photo|email|address/i);
  const writes:any[]=[];enqueueChatWhatsAppNotification({create:(...args)=>writes.push(args)},message,f.policy);assert.equal(writes[0][0],CHAT_WHATSAPP_JOBS);assert.equal(writes[0][1],job.id);
});
test('unread owner digest waits ten minutes, claims once and sends only count plus the TEST dashboard link',async()=>{
  const f=fixture(),a=f.append();f.append('client-two');f.store.set('kraken_chat_email_jobs','sentinel',{status:'queued',privateText:'keep email intact'});
  f.advance(CHAT_WHATSAPP_DELAY_MS-1);assert.equal((await f.service.runDue()).accepted,0);f.advance(1);
  await Promise.all([f.service.runDue(),f.service.runDue(),f.service.runDue()]);assert.equal(f.requests.length,1);
  const request=f.requests[0];assert.equal(request.url,'https://graph.facebook.com/v27.0/12345678901/messages');assert.equal(request.options.redirect,'error');
  assert.equal(request.body.to,ownerPhone.slice(1));assert.equal(request.body.type,'template');
  assert.deepEqual(request.body.template.components,[{type:'body',parameters:[{type:'text',text:'2'},{type:'text',text:f.policy.dashboardUrl}]}]);
  assert.doesNotMatch(JSON.stringify(request.body),/PRIVATE CUSTOMER|client-one|client-two|photo|booking|address|gmail/);
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'accepted');assert.equal((await f.service.runDue()).accepted,0);
  assert.deepEqual(await f.store.get('kraken_chat_email_jobs','sentinel'),{status:'queued',privateText:'keep email intact'});
});
test('newer messages keep their own ten-minute delay and owner sends stay at most one per ten minutes',async()=>{
  const f=fixture(),a=f.append();f.advance(60_000);const b=f.append('client-two');f.advance(CHAT_WHATSAPP_DELAY_MS-60_000);
  await f.service.runDue();assert.equal(f.requests.length,1);assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'accepted');assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,b.job!.id)).status,'queued');
  f.advance(60_000);await f.service.runDue();assert.equal(f.requests.length,1);f.advance(CHAT_WHATSAPP_DELAY_MS-60_000);await f.service.runDue();assert.equal(f.requests.length,2);
});
test('messages read before dispatch and invalid/live-scope contacts are cancelled',async()=>{
  const f=fixture(),a=f.append(),b=f.append('client-two');f.store.set('kraken_chat_conversations','client-one',{...await f.store.get('kraken_chat_conversations','client-one'),adminReadSequence:a.message.sequence});
  f.store.set('kraken_chat_private','client-two',{ownerUid:'client-two',email:'unapproved@example.com',isTest:true});f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal(f.requests.length,0);
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).reason,'already_read');assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,b.job!.id)).reason,'invalid_test_scope');
});
test('a disabled or unverified TEST owner prevents any dispatch',async()=>{
  const f=fixture();f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);f.setVerified(false);await assert.rejects(f.service.runDue(),{code:'CHAT_WHATSAPP_OWNER_NOT_VERIFIED'});assert.equal(f.requests.length,0);
});
test('uncertain provider acceptance is never automatically retried and secrets do not escape errors',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;throw Error('secret-token-private-response');}),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);
  assert.equal((await f.service.runDue()).unknown,1);assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).reason,'outcome_unknown_do_not_resend');f.advance(20*CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal(calls,1);
  await assert.rejects(f.transport.send({count:1,claimId:'a'.repeat(64)}),(error:any)=>error.code==='CHAT_WHATSAPP_OUTCOME_UNKNOWN'&&!error.message.includes('secret-token'));
});
test('definitely rejected rate-limit requests retry at most twice; permanent rejections do not retry',async()=>{
  let calls=0;const f=fixture(async()=>{calls++;return json({private:'provider text'},429);}),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'queued');
  f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'failed');f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal(calls,2);
  const g=fixture(async()=>json({private:'hidden'},403)),b=g.append();g.advance(CHAT_WHATSAPP_DELAY_MS);await g.service.runDue();assert.equal((await g.store.get(CHAT_WHATSAPP_JOBS,b.job!.id)).status,'failed');
});
test('interrupted processing is marked unknown and is not resent',async()=>{
  const f=fixture(),a=f.append();f.store.set(CHAT_WHATSAPP_JOBS,a.job!.id,{...a.job,status:'processing',claimId:'a'.repeat(64),claimedAt:start});f.advance(60_001);await f.service.runDue();
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).reason,'interrupted_dispatch_do_not_resend');assert.equal(f.requests.length,0);
});
test('transport rejects arbitrary destinations, templates, media or forged capabilities before fetch',async()=>{
  const f=fixture();for(const extra of[{to:'+41790000002'},{text:'customer contents'},{media:'https://example.com/private.jpg'},{template:'hello_world'}])await assert.rejects(f.transport.send({count:1,claimId:'a'.repeat(64),...extra} as any),{code:'CHAT_WHATSAPP_INVALID_ALERT'});
  assert.equal(f.requests.length,0);
  assert.throws(()=>createGraphChatWhatsAppTestTransport({policy:{...f.policy} as any,accessToken,fetcher:async()=>{throw Error('must not fetch');}}),{code:'CHAT_WHATSAPP_SECRETS_REQUIRED'});
  assert.throws(()=>createChatWhatsAppService({policy:f.policy,store:f.store,transport:{send:async()=>({id:wamid})},verifyOwner:async()=>true}),{code:'CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED'});
});
test('HTTP success with malformed acceptance remains unknown rather than claiming delivery',async()=>{
  for(const body of[{messages:[{id:wamid}]},{messaging_product:'whatsapp',messages:[{id:'invalid'}]},{messaging_product:'whatsapp',messages:[{id:wamid}],contacts:[{wa_id:'9999'}]}]){
    const f=fixture(async()=>json(body)),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);assert.equal((await f.service.runDue()).unknown,1);assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'unknown');
  }
});
test('signed delivered/read webhooks are scoped, monotonic and replay-safe',async()=>{
  const f=fixture(),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();
  for(const status of['delivered','read','sent','failed','read']){const s=signed(event(status));await f.service.receive(s.raw,s.signature,appSecret);}
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'read');
  assert.equal([...f.store.rows].filter(([path])=>path.startsWith(CHAT_WHATSAPP_RECEIPTS+'/')).length,1);
  const data=JSON.stringify([...f.store.rows].filter(([path])=>path.startsWith(CHAT_WHATSAPP_RECEIPTS+'/')));assert.doesNotMatch(data,/PRIVATE|photo|email|customer|address/);
});
test('forged signatures, altered payloads and unrelated phone/account/recipient statuses cannot update delivery',async()=>{
  const f=fixture(),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();const s=signed(event());
  await assert.rejects(f.service.receive(s.raw,'sha256='+'0'.repeat(64),appSecret),{code:'CHAT_WHATSAPP_INVALID_SIGNATURE'});
  await assert.rejects(f.service.receive(Buffer.from(s.raw.toString().replace('delivered','read')),s.signature,appSecret),{code:'CHAT_WHATSAPP_INVALID_SIGNATURE'});
  const wrongAccount=event();wrongAccount.entry[0].id='2222222222';const wrongPhone=event();wrongPhone.entry[0].changes[0].value.metadata.phone_number_id='2222222222';
  for(const value of[wrongAccount,wrongPhone,event('delivered',{recipient_id:'41790000002'}),event('delivered',{timestamp:String(Math.floor(start/1000)-2)})]){const v=signed(value);assert.equal((await f.service.receive(v.raw,v.signature,appSecret)).applied,0);}
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'accepted');
});
test('a delivery webhook racing HTTP acceptance is retained and applied when the dispatch is finalized',async()=>{
  let f:ReturnType<typeof fixture>;
  f=fixture(async()=>{const v=signed(event('delivered'));await f.service.receive(v.raw,v.signature,appSecret);return json({messaging_product:'whatsapp',messages:[{id:wamid}]});});
  const a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'delivered');
});
test('webhook failure is terminal but a later verified delivery can correct it without a resend',async()=>{
  const f=fixture(),a=f.append();f.advance(CHAT_WHATSAPP_DELAY_MS);await f.service.runDue();
  for(const status of['failed','sent']){const v=signed(event(status));await f.service.receive(v.raw,v.signature,appSecret);}
  assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'failed');const v=signed(event('delivered'));await f.service.receive(v.raw,v.signature,appSecret);assert.equal((await f.store.get(CHAT_WHATSAPP_JOBS,a.job!.id)).status,'delivered');
});
test('disabled routes initialize nothing; unauthorized maintenance and bad signatures fail before runtime initialization',async()=>{
  const{config,env}=configuration();let initialized=0;
  const chatTest={config,getRuntime:async()=>{initialized++;return{config,mode:'test'};}};
  assert.equal(createConnectedChatWhatsAppRoutes({chatTest,env:{...env,KRAKEN_CHAT_TEST_WHATSAPP_ENABLED:'false'}}).enabled,false);
  const app=express(),routes=createConnectedChatWhatsAppRoutes({chatTest,env,createRuntime:()=>({maintenance:(_req:any,res:any)=>res.json({accepted:0}),webhook:(_req:any,res:any)=>res.json({received:true}),verify:(_req:any,res:any)=>res.send('123')} as any)});routes.mountEarly(app);
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const port=(server.address() as any).port;
  try{
    const origin=`http://127.0.0.1:${port}`;
    assert.equal((await fetch(origin+CHAT_TEST_WHATSAPP_MAINTENANCE)).status,401);
    assert.equal((await fetch(origin+CHAT_TEST_WHATSAPP_WEBHOOK,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':'sha256='+'0'.repeat(64)},body:'{}'})).status,401);
    assert.equal((await fetch(origin+CHAT_TEST_WHATSAPP_WEBHOOK+'?hub.verify_token=wrong')).status,403);assert.equal(initialized,0);
    const response=await fetch(origin+CHAT_TEST_WHATSAPP_MAINTENANCE,{headers:{Authorization:'Bearer '+env.KRAKEN_CHAT_TEST_CRON_SECRET}});assert.equal(response.status,200);assert.equal(initialized,1);assert.match(response.headers.get('Cache-Control')||'',/no-store/);
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
