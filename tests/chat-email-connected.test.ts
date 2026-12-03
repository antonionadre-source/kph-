import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createConnectedChatEmailPolicy,createResendChatTestTransport,createResendChatReceiver,createChatConnectedEmailRuntime,createChatTestSuppressionStore} from '../server/chat-email-connected.ts';
import {readChatCloudTestServerConfig} from '../server/chat-test-config.ts';
import {renderChatEmail} from '../server/chat-email-content.ts';
import {connectedChatSenderMatches} from '../server/chat-email-connected-policy.ts';
import {createChatEmailService,createChatReplyAddress,notificationJobForMessage,CHAT_MAIL_JOBS,type ChatEmailStore,type ChatEmailTransaction} from '../server/chat-email.ts';
const primary='antonionadre2@gmail.com',alias='antonionadre2+kraken-chat-test@gmail.com';
const id='4ef9a417-02e9-4d39-ad75-9611e0fcc33c',key='re_TEST_fake_key_for_contract_tests_only';
const configuration={mode:'test' as const,projectId:'kraken-chat-test-20261203',origin:'https://kraken-chat-test-example.vercel.app',allowedRecipients:[primary,alias],ownerEmail:primary,from:'kai@krakenpfm.ch',replyDomain:'krakentest.resend.app'};
const mail={to:alias,replyTo:'r-test@krakentest.resend.app',subject:'[TEST] New message',text:'TEST text',html:'<p>TEST</p>',idempotencyKey:'chat-test:'+'a'.repeat(64),createdAt:Date.now()};
const json=(value:any,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

test('connected TEST policy rejects production, arbitrary projects, mailbox aliases and receiving domains',()=>{
  assert.equal(createConnectedChatEmailPolicy(configuration).projectId,configuration.projectId);
  for(const change of[{mode:'live'},{projectId:'vivid-kite-477020-h6'},{projectId:'random-project'},{origin:'https://krakenpfm.ch'},{origin:'https://www.krakenpfm.ch'},{origin:'https://prod.krakenpfm.ch'},{origin:'http://external.example'},{origin:'https://user:secret@example.com'},{allowedRecipients:['another@gmail.com']},{allowedRecipients:['antonionadre2+not-approved@gmail.com']},{allowedRecipients:['antonionadre2@googlemail.com']},{replyDomain:'krakenpfm.ch'},{replyDomain:'attacker.example'}])assert.throws(()=>createConnectedChatEmailPolicy({...configuration,...change} as any));
});
test('TEST alias matching never canonicalizes another Gmail address or an unapproved plus alias',()=>{
  const policy=createConnectedChatEmailPolicy(configuration);
  assert.equal(connectedChatSenderMatches(policy,alias,primary),true);
  assert.equal(connectedChatSenderMatches(policy,alias,alias),true);
  for(const sender of['antonionadre2+other@gmail.com','a.ntonionadre2@gmail.com','antonionadre2@googlemail.com','someone@gmail.com','antonionadre2@example.com'])assert.equal(connectedChatSenderMatches(policy,alias,sender),false);
});
test('network transport enforces exact recipients/suppression before calling the fixed Resend endpoint',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration),requests:any[]=[];
  const transport=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async(url,options)=>{requests.push({url,options});return json({id});}});
  assert.deepEqual(await transport.send(mail),{id});assert.equal(requests.length,1);assert.equal(requests[0].url,'https://api.resend.com/emails');
  const data=JSON.parse(requests[0].options.body);assert.deepEqual(data.to,[alias]);assert.equal(data.from,'Kraken PFM TEST <kai@krakenpfm.ch>');assert.equal(data.reply_to,mail.replyTo);assert.equal(requests[0].options.headers['Idempotency-Key'],mail.idempotencyKey);assert.equal(requests[0].options.redirect,'error');
  await assert.rejects(transport.send({...mail,to:'customer@example.com'}),{code:'CHAT_MAIL_RECIPIENT_BLOCKED'});assert.equal(requests.length,1);
  const blocked=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>true,fetcher:async()=>{throw Error('must not send');}});
  await assert.rejects(blocked.send(mail),{code:'CHAT_MAIL_RECIPIENT_SUPPRESSED'});
  const failedLedger=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>{throw Error('private database error');},fetcher:async()=>{throw Error('must not send');}});
  await assert.rejects(failedLedger.send(mail),(error:any)=>error.code==='CHAT_TEST_SUPPRESSION_UNAVAILABLE'&&error.definitelyNotSent===true);
  await assert.rejects(transport.send({...mail,subject:'Ordinary production mail'}),{code:'CHAT_TEST_MAIL_INVALID'});
});
test('provider outcomes distinguish safe rejection from uncertain acceptance without leaking response data',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration);
  for(const [response,definite,permanent] of[[json({private:'hidden'},403),true,true],[json({},429),true,false],[json({},500),false,false],[json({wrong:'shape'}),false,false]] as const){
    const transport=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async()=>response});
    await assert.rejects(transport.send(mail),(error:any)=>error.definitelyNotSent===definite&&error.permanent===permanent&&!error.message.includes('hidden'));
  }
  const failed=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async()=>{throw new Error('secret-token-unrelated');}});
  await assert.rejects(failed.send(mail),(error:any)=>error.code==='CHAT_TEST_RESEND_OUTCOME_UNKNOWN'&&!error.message.includes('secret-token'));
});
test('an explicit free-workspace TEST mapping delivers the alias notification only to the authorised primary inbox',async()=>{
  const policy=createConnectedChatEmailPolicy({...configuration,from:'onboarding@resend.dev',deliverToPrimary:true}),sent:any[]=[];
  const transport=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async(_url,options)=>{sent.push(JSON.parse(String(options?.body)));return json({id});}});
  await transport.send(mail);assert.deepEqual(sent[0].to,[primary]);assert.equal(sent[0].from,'Kraken PFM TEST <onboarding@resend.dev>');assert.equal(sent[0].reply_to,mail.replyTo);
  await assert.rejects(transport.send({...mail,to:'antonionadre2+other@gmail.com'}),{code:'CHAT_MAIL_RECIPIENT_BLOCKED'});assert.equal(sent.length,1);
});
test('a full grouped owner digest preserves all 100 allowed plain-text messages after HTML escaping',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration),content=renderChatEmail({audience:'owner',locale:'es',origin:policy.origin,messages:Array.from({length:100},()=>({text:'&'.repeat(2000),name:'TEST client'}))});
  assert.ok(content.html.length>300000);let calls=0;
  const transport=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async()=>{calls++;return json({id});}});
  assert.deepEqual(await transport.send({...mail,...content,to:primary,replyTo:undefined}),{id});assert.equal(calls,1);
});
test('received-email attestation uses provider DKIM/DMARC data, never forged headers or cloned objects',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration),auth:any={dkim:'pass',dmarc:'pass',spf:'pass'};let requests=0;
  const receiver=createResendChatReceiver({policy,apiKey:key,fetcher:async(url,options)=>{
    assert.equal(url,`https://api.resend.com/emails/receiving/${id}?html_format=cid`);assert.equal(options?.redirect,'error');requests++;
    return json({id,from:primary,to:[mail.replyTo],text:'Confirmed',html:null,headers:{'authentication-results':'dkim=pass; dmarc=pass'},authentication:structuredClone(auth)});
  }});
  const email=await receiver.fetchReceived(id);assert.equal(await receiver.verifyInboundSender(email),true);assert.equal(await receiver.verifyInboundSender({...email}),false);
  for(const verdict of[undefined,null,{},...['pass','gray'].flatMap(dmarc=>['fail','gray','unknown','processing_failed',undefined].map(dkim=>({dkim,dmarc}))),...['fail','unknown','processing_failed',undefined].map(dmarc=>({dkim:'pass',dmarc}))]){
    const untrusted=createResendChatReceiver({policy,apiKey:key,fetcher:async()=>json({id,from:primary,to:[mail.replyTo],text:'No proof',html:null,headers:{'authentication-results':'dkim=pass; dmarc=pass'},authentication:verdict})});
    assert.equal(await untrusted.verifyInboundSender(await untrusted.fetchReceived(id)),false);
  }
  await assert.rejects(receiver.fetchReceived('../arbitrary-path'),{code:'CHAT_EMAIL_INVALID_EVENT'});assert.equal(requests,1);
});
test('only the two policy-approved Gmail senders can use provider-attested aligned DKIM with DMARC gray',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration);
  for(const from of[primary,alias]){
    const receiver=createResendChatReceiver({policy,apiKey:key,fetcher:async()=>json({id,from,to:[mail.replyTo],text:'Gmail reply',html:null,headers:{},authentication:{dkim:'pass',dmarc:'gray',spf:'pass'}})});
    const email=await receiver.fetchReceived(id);
    assert.equal(await receiver.verifyInboundSender(email),true);
    assert.equal(await receiver.verifyInboundSender({...email,authentication:{dkim:'pass',dmarc:'pass'}} as any),false);
  }
  for(const from of['other@gmail.com','antonionadre2+other@gmail.com','a.ntonionadre2@gmail.com','antonionadre2@googlemail.com','antonionadre2@example.com']){
    const receiver=createResendChatReceiver({policy,apiKey:key,fetcher:async()=>json({id,from,to:[mail.replyTo],text:'Unapproved reply',html:null,headers:{'authentication-results':'dkim=pass; dmarc=pass'},authentication:{dkim:'pass',dmarc:'gray'}})});
    await assert.rejects(receiver.fetchReceived(id),{code:'CHAT_EMAIL_INVALID_EVENT'});
  }
  const primaryOnly=createConnectedChatEmailPolicy({...configuration,allowedRecipients:[primary]});
  const excludedAlias=createResendChatReceiver({policy:primaryOnly,apiKey:key,fetcher:async()=>json({id,from:alias,to:[mail.replyTo],text:'Outside explicit policy',html:null,headers:{},authentication:{dkim:'pass',dmarc:'gray'}})});
  await assert.rejects(excludedAlias.fetchReceived(id),{code:'CHAT_EMAIL_INVALID_EVENT'});
});

class Memory implements ChatEmailStore{
  rows=new Map<string,any>();tail=Promise.resolve();
  get=async(c:string,id:string)=>structuredClone(this.rows.get(c+'/'+id)||null);
  set(c:string,id:string,value:any){this.rows.set(c+'/'+id,structuredClone(value));}
  due=async(now:number,limit:number)=>[...this.rows].filter(([path,row])=>path.startsWith(CHAT_MAIL_JOBS+'/')&&row.status==='queued'&&row.dueAt<=now).map(([,row])=>structuredClone(row)).slice(0,limit);
  pendingOwner=async(limit:number)=>[...this.rows].filter(([path,row])=>path.startsWith(CHAT_MAIL_JOBS+'/')&&row.status==='queued'&&row.audience==='owner').map(([,row])=>structuredClone(row)).slice(0,limit);
  async transact<T>(work:(tx:ChatEmailTransaction)=>Promise<T>){const result=this.tail.then(async()=>{const writes:any[]=[];const value=await work({get:this.get,set:(...args)=>writes.push(args)});for(const args of writes)this.set(args[0],args[1],args[2]);return value;});this.tail=result.then(()=>undefined,()=>undefined);return result;}
}
test('connected outbox waits ten minutes and accepts an authenticated primary reply only for its signed TEST alias conversation',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration),store=new Memory(),sent:any[]=[];let time=Date.now();
  const transport=createResendChatTestTransport({policy,apiKey:key,isSuppressed:async()=>false,fetcher:async(_url,options)=>{sent.push(JSON.parse(String(options?.body)));return json({id});}});
  const message={id:'message-1',conversationId:'test-client',ownerUid:'test-client',author:'admin' as const,text:'Can you confirm?',bookingId:null,createdAt:new Date(time).toISOString(),sequence:1,channel:'Web' as const,locale:'es'};
  store.set('kraken_chat_conversations','test-client',{id:'test-client',ownerUid:'test-client',isTest:true,customerReadSequence:0,locale:'es',emailNotifications:true});store.set('kraken_chat_private','test-client',{ownerUid:'test-client',email:alias,name:'TEST client',isTest:true});store.set('kraken_chat_conversations/test-client/messages',message.id,message);const job=notificationJobForMessage(message)!;store.set(CHAT_MAIL_JOBS,job.id,job);
  const secret='whsec_'+Buffer.from('TEST-svix-only-secret-not-for-provider').toString('base64'),receivedId=crypto.randomUUID(),appends:any[]=[];
  const receiver=createResendChatReceiver({policy,apiKey:key,fetcher:async()=>json({id:receivedId,from:primary,to:[sent[0].reply_to],text:'Sí, confirmado.',html:null,headers:{},authentication:{dkim:'pass',dmarc:'gray',spf:'pass'}})});
  const service=createChatEmailService({store,sink:transport,connectedPolicy:policy,ownerEmail:primary,origin:policy.origin,replyDomain:policy.replyDomain,replySecret:'TEST-reply-secret-at-least-thirty-two-characters',webhookSecret:secret,clock:()=>time,...receiver,identity:async uid=>({uid,email:alias,emailVerified:true}),appendInbound:async(...args)=>{appends.push(args);return{id:'reply-1'};}});
  time+=599999;assert.equal((await service.runDue()).sent,0);time++;assert.equal((await service.runDue()).sent,1);assert.equal(sent.length,1);assert.deepEqual(sent[0].to,[alias]);assert.equal((await service.runDue()).sent,0);
  const event={type:'email.received',data:{email_id:receivedId,from:primary,to:[sent[0].reply_to]}},raw=Buffer.from(JSON.stringify(event)),eventId='msg_'+crypto.randomUUID(),stamp=String(Math.floor(Date.now()/1000)),signature=crypto.createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(eventId+'.'+stamp+'.'+raw).digest('base64');
  assert.equal((await service.receive(raw,{'svix-id':eventId,'svix-timestamp':stamp,'svix-signature':'v1,'+signature})).messageId,'reply-1');assert.equal(appends.length,1);assert.equal(appends[0][0].uid,'test-client');assert.equal(appends[0][0].email,alias);assert.equal(appends[0][2].conversationId,'test-client');assert.equal(appends[0][3].channel,'E-Mail');
  assert.throws(()=>createChatEmailService({store,sink:{send:async()=>({id})},connectedPolicy:policy,ownerEmail:primary,origin:policy.origin,replyDomain:policy.replyDomain,replySecret:'x'.repeat(32)}),{code:'CHAT_MAIL_TEST_CONFIGURATION_REQUIRED'});
  assert.throws(()=>createChatReplyAddress({conversationId:'test-client',domain:policy.replyDomain,secret:'x'.repeat(32),now:time}),{code:'CHAT_REPLY_CONFIG_REQUIRED'});
});

function fakeDatabase(){
  const rows=new Map<string,any>(),document=(path:string)=>({path,async get(){return{exists:rows.has(path),data:()=>rows.get(path)};}});
  const query=(name:string):any=>({doc:(id:string)=>document(name+'/'+id),where:()=>query(name),orderBy:()=>query(name),limit:()=>query(name),async get(){return{docs:[]};}});
  return{projectId:configuration.projectId,databaseId:'(default)',collection:query,async runTransaction(work:any){return work({get:async(ref:any)=>ref.get(),set:(ref:any,value:any)=>rows.set(ref.path,value)});},rows};
}
const signingSecret='whsec_'+Buffer.from('TEST-only-webhook-secret-for-unit-tests').toString('base64');
function sign(event:any){const raw=Buffer.from(JSON.stringify(event)),eventId='msg_'+crypto.randomUUID(),stamp=String(Math.floor(Date.now()/1000)),signature=crypto.createHmac('sha256',Buffer.from(signingSecret.slice(6),'base64')).update(eventId+'.'+stamp+'.'+raw).digest('base64');return{raw,headers:{'svix-id':eventId,'svix-timestamp':stamp,'svix-signature':'v1,'+signature}};}
test('TEST suppression is signature/tag/sender scoped and blocks both roles sharing the authorised inbox',async()=>{
  const policy=createConnectedChatEmailPolicy(configuration),db=fakeDatabase(),ledger=createChatTestSuppressionStore(db as any,policy);
  const event={type:'email.bounced',data:{from:policy.from,to:[alias],tags:{environment:'kraken_chat_test'}}};
  assert.equal(await ledger.isSuppressed(alias),false);
  const foreign=sign({...event,data:{...event.data,tags:{environment:'production'}}});assert.equal((await ledger.apply(foreign.raw,foreign.headers,signingSecret)).ignored,true);assert.equal(db.rows.size,0);
  const own=sign(event);await ledger.apply(own.raw,own.headers,signingSecret);await ledger.apply(own.raw,own.headers,signingSecret);assert.equal(db.rows.size,1);
  assert.equal(await ledger.isSuppressed(alias),true);assert.equal(await ledger.isSuppressed(primary),true);assert.equal(await ledger.isSuppressed('other@example.com'),true);
  await assert.rejects(ledger.apply(own.raw,{...own.headers,'svix-signature':'v1,forged'},signingSecret),{code:'INVALID_SIGNATURE'});
});
test('connected runtime requires separate secrets and gates webhook signatures and the maintenance runner',async()=>{
  const env={KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_EMAIL_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:configuration.projectId,BOOKING_FIREBASE_PROJECT_ID:configuration.projectId,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:configuration.origin,APP_URL:configuration.origin,PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'x'.repeat(40),FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:configuration.projectId,client_email:`server@${configuration.projectId}.iam.gserviceaccount.com`,private_key:'-----BEGIN PRIVATE KEY-----unit-test-only'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify([primary,alias]),KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY:key,KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY:key,KRAKEN_CHAT_TEST_EMAIL_FROM:'onboarding@resend.dev',KRAKEN_CHAT_TEST_REPLY_DOMAIN:configuration.replyDomain,KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET:signingSecret,KRAKEN_CHAT_TEST_REPLY_SECRET:'reply-unit-test-secret-'+ 'x'.repeat(40),KRAKEN_CHAT_TEST_CRON_SECRET:'cron-unit-test-secret-'+ 'x'.repeat(40)};
  const config=readChatCloudTestServerConfig(env)!,db=fakeDatabase(),runtime=createChatConnectedEmailRuntime({config,db:db as any,auth:{getUser:async()=>{throw Error('must not query');}},chat:{send:async()=>{throw Error('must not append');}},env,fetcher:async()=>{throw Error('must not send');}});
  assert.throws(()=>createChatConnectedEmailRuntime({config,db:db as any,auth:{} as any,chat:{} as any,env:{...env,KRAKEN_CHAT_TEST_EMAIL_ENABLED:'false'}}),{code:'CHAT_TEST_MAIL_CONFIGURATION_REQUIRED'});
  assert.throws(()=>createChatConnectedEmailRuntime({config,db:db as any,auth:{} as any,chat:{} as any,env:{...env,KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY:'',RESEND_API_KEY:key}}),{code:'CHAT_TEST_RESEND_KEY_REQUIRED'});
  async function invoke(handler:any,request:any){const result={status:200,body:null as any};const response={set(){return this;},status(value:number){result.status=value;return this;},json(value:any){result.body=value;return this;},end(){return this;}};await handler(request,response,()=>{});return result;}
  assert.equal((await invoke(runtime.maintenance,{method:'POST',get:()=>''})).status,401);
  const maintenance=await invoke(runtime.maintenance,{method:'POST',get:(name:string)=>name==='Authorization'?'Bearer '+env.KRAKEN_CHAT_TEST_CRON_SECRET:''});assert.equal(maintenance.status,200);assert.equal(maintenance.body.sent,0);
  const bad=await invoke(runtime.webhook,{method:'POST',body:Buffer.from('{}'),get:()=>''});assert.equal(bad.status,401);
  const signed=sign({type:'email.received',data:{email_id:'wrong',from:primary,to:[]}}),rejected=await invoke(runtime.webhook,{method:'POST',body:signed.raw,get:(name:string)=>(signed.headers as any)[name]||''});assert.equal(rejected.status,200);assert.equal(rejected.body.rejected,true);
});
