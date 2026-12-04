import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatService} from '../server/chat-service.ts';
import {canonicalHash,DashboardError} from '../server/dashboard-domain.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore,type ChatTransaction} from '../server/chat-store.ts';
import {readChatCloudTestServerConfig} from '../server/chat-test-config.ts';
import {readChatWhatsAppTestPolicy} from '../server/chat-whatsapp-connected-policy.ts';
import {CHAT_WHATSAPP_JOBS} from '../server/chat-whatsapp.ts';
import type {DashboardActor} from '../server/dashboard-service.ts';

const time=Date.parse('2026-12-04T12:00:00Z');
const customer:DashboardActor={uid:'whatsapp-integration-client',email:'antonionadre2+kraken-chat-test@gmail.com',name:'TEST customer',verified:true,admin:false,locale:'es'};
const owner:DashboardActor={uid:'whatsapp-integration-owner',email:'antonionadre2@gmail.com',name:'TEST owner',verified:true,admin:true,locale:'es'};
function policy(){
  const config=readChatCloudTestServerConfig({KRAKEN_CHAT_TEST_ENABLED:'true',VERCEL_ENV:'preview',KRAKEN_CHAT_TEST_PROJECT_ID:'kraken-chat-test',BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test',KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:'https://kpfm-chat-test-example.vercel.app',APP_URL:'https://kpfm-chat-test-example.vercel.app',PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'t'.repeat(32),FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'kraken-chat-test',client_email:'test@kraken-chat-test.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nTEST FIXTURE'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify([customer.email,owner.email])})!;
  return readChatWhatsAppTestPolicy(config,{KRAKEN_CHAT_TEST_WHATSAPP_ENABLED:'true',KRAKEN_CHAT_TEST_WHATSAPP_OWNER_E164:'+41790000001',KRAKEN_CHAT_TEST_WHATSAPP_OWNER_VERIFIED_E164:'+41790000001',KRAKEN_CHAT_TEST_WHATSAPP_SENDER_IS_TEST:'true',KRAKEN_CHAT_TEST_WHATSAPP_PHONE_NUMBER_ID:'12345678901',KRAKEN_CHAT_TEST_WHATSAPP_WABA_ID:'98765432101',KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE:'kraken_chat_test_owner_unread',KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE_LANG:'es',KRAKEN_CHAT_TEST_WHATSAPP_GRAPH_VERSION:'v27.0',KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT:new Date(time).toISOString()},time)!;
}
function fixture(){
  const rows=new Map<string,any>();let tail=Promise.resolve(),failCreatesIn='';
  const get=async(c:string,id:string)=>structuredClone(rows.get(c+'/'+id)||null);
  const entries=(c:string)=>[...rows].filter(([path])=>path.startsWith(c+'/')&&!path.slice(c.length+1).includes('/')).map(([,row])=>structuredClone(row));
  const store:ChatStore={get,conversations:async()=>entries(C.conversations),messages:async(uid,before)=>entries(chatMessagesPath(uid)).filter(row=>before===undefined||row.sequence<before).sort((a,b)=>b.sequence-a.sequence).slice(0,31),legacyMessages:async uid=>entries('integration_legacy').filter(row=>row.ownerUid===uid),
    async transact(actor,operation,key,payload,work){
      const operationId=canonicalHash({actor,operation,key}),fingerprint=canonicalHash(payload);
      const run=tail.then(async()=>{
        const previous=rows.get(C.operations+'/'+operationId);
        if(previous){if(previous.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:structuredClone(previous.data)};}
        const writes:Array<{c:string;id:string;value:any;create?:boolean}>=[];
        const tx:ChatTransaction={get,set:(c,id,value)=>writes.push({c,id,value:structuredClone(value)}),create:(c,id,value)=>writes.push({c,id,value:structuredClone(value),create:true})};
        const data=await work(tx),created=new Set<string>();
        for(const row of writes)if(row.create){if(row.c===failCreatesIn)throw Error('INJECTED_TRANSACTION_FAILURE');const path=row.c+'/'+row.id;assert.equal(rows.has(path)||created.has(path),false);created.add(path);}
        for(const row of writes)rows.set(row.c+'/'+row.id,row.value);rows.set(C.operations+'/'+operationId,{fingerprint,data:structuredClone(data)});return{replay:false,data:structuredClone(data)};
      });tail=run.then(()=>undefined,()=>undefined);return run;
    },
  };
  const enabled=createChatService({store,mode:'test',clock:()=>time,whatsappPolicy:policy()}),disabled=createChatService({store,mode:'test',clock:()=>time});
  return{store,rows,entries,enabled,disabled,failCreates:(c:string)=>{failCreatesIn=c;}};
}

test('the real send transaction creates one independent WhatsApp job on a new customer message, never on replay or admin reply',async()=>{
  const f=fixture();await f.enabled.load(customer);
  const input={conversationId:customer.uid,text:'Private words stay in chat'};
  const sent=await Promise.all([f.enabled.send(customer,'same-whatsapp-intent',input),f.enabled.send(customer,'same-whatsapp-intent',input)]);
  assert.deepEqual(sent[0],sent[1]);assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,1);assert.equal(f.entries(C.email).length,1);assert.equal(f.entries(chatMessagesPath(customer.uid)).length,1);
  assert.equal(f.entries(CHAT_WHATSAPP_JOBS)[0].messageId,sent[0].id);assert.doesNotMatch(JSON.stringify(f.entries(CHAT_WHATSAPP_JOBS)),/Private words/);
  await f.enabled.send(owner,'owner-reply',{conversationId:customer.uid,text:'Reply'});assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,1);assert.equal(f.entries(C.email).length,2);
  await assert.rejects(f.enabled.send(customer,'same-whatsapp-intent',{...input,text:'Conflicting intent'}),{code:'IDEMPOTENCY_MISMATCH'});assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,1);
});
test('enabling WhatsApp does not backfill an old replay or legacy import, even with an activation-day timestamp',async()=>{
  const f=fixture();f.rows.set('integration_legacy/original',{id:'original',ownerUid:customer.uid,bookingId:null,author:'customer',text:'Existing history',createdAt:new Date(time).toISOString(),locale:'es'});
  await f.enabled.load(customer);assert.equal(f.entries(chatMessagesPath(customer.uid)).length,1);assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,0);assert.equal(f.entries(C.email).length,0);
  const oldIntent={conversationId:customer.uid,text:'Sent while WhatsApp was disabled'};
  const old=await f.disabled.send(customer,'before-whatsapp',oldIntent);assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,0);
  assert.deepEqual(await f.enabled.send(customer,'before-whatsapp',oldIntent),old);assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,0);
  const fresh=await f.enabled.send(customer,'after-whatsapp',{conversationId:customer.uid,text:'New message'});assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,1);assert.equal(f.entries(CHAT_WHATSAPP_JOBS)[0].messageId,fresh.id);
});
test('WhatsApp enqueue failure rolls back the message, its email job and audit atomically',async()=>{
  const f=fixture();await f.enabled.load(customer);const before=f.entries(C.audit).length;f.failCreates(CHAT_WHATSAPP_JOBS);
  await assert.rejects(f.enabled.send(customer,'atomic-whatsapp-failure',{conversationId:customer.uid,text:'Do not partially persist'}),/INJECTED_TRANSACTION_FAILURE/);
  assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,0);assert.equal(f.entries(C.email).length,0);assert.equal(f.entries(chatMessagesPath(customer.uid)).length,0);assert.equal(f.entries(C.audit).length,before);
  f.failCreates('');await f.enabled.send(customer,'atomic-whatsapp-failure',{conversationId:customer.uid,text:'Do not partially persist'});assert.equal(f.entries(CHAT_WHATSAPP_JOBS).length,1);assert.equal(f.entries(C.email).length,1);
});
test('chat service rejects an unbranded WhatsApp policy before a request can write',()=>{
  const f=fixture();assert.throws(()=>createChatService({store:f.store,mode:'test',whatsappPolicy:{...policy()}}),{code:'CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED'});assert.equal(f.rows.size,0);
});
