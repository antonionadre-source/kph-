import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalHash,DashboardError} from '../server/dashboard-domain.ts';
import {createChatService} from '../server/chat-service.ts';
import {createChatHandler} from '../server/chat-handler.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore,type ChatTransaction} from '../server/chat-store.ts';
import type {DashboardActor} from '../server/dashboard-service.ts';

const a:DashboardActor={uid:'chat-client-a',email:'client-a@example.test',name:'TEST Client A',verified:true,admin:false,locale:'de'};
const b:DashboardActor={uid:'chat-client-b',email:'client-b@example.test',name:'TEST Client B',verified:true,admin:false,locale:'es'};
const owner:DashboardActor={uid:'chat-owner',email:'test-owner@example.test',name:'TEST Owner',verified:true,admin:true,locale:'es'};
const copy=<T>(value:T):T=>structuredClone(value);
function fixture(initial=Date.parse('2026-12-03T10:00:00Z')){
  const rows=new Map<string,any>();let time=initial,lock=Promise.resolve();
  const get=(collection:string,id:string)=>copy(rows.get(`${collection}/${id}`)||null);
  const entries=(collection:string)=>[...rows.entries()].filter(([key])=>key.startsWith(collection+'/')&&!key.slice(collection.length+1).includes('/')).map(([,value])=>copy(value));
  const store:ChatStore={
    get:async(name,id)=>get(name,id),
    conversations:async()=>entries(C.conversations).sort((x,y)=>y.updatedAt.localeCompare(x.updatedAt)),
    messages:async(uid,before)=>entries(chatMessagesPath(uid)).filter(row=>before===undefined||row.sequence<before).sort((x,y)=>y.sequence-x.sequence).slice(0,31),
    legacyMessages:async uid=>entries('kraken_dashboard_messages').filter(message=>{
      const booking=get('kraken_bookings',message.bookingId);return booking?.ownerUid===uid&&(booking.mode==='test'||booking.isTest===true||booking.dashboard?.isTest===true);
    }),
    async transact(actor,operation,key,payload,work){
      let unlock:()=>void;const previousLock=lock;lock=new Promise(resolve=>unlock=resolve);await previousLock;
      try{
        const path=`${C.operations}/${canonicalHash({actor,operation,key})}`,previous=rows.get(path),fingerprint=canonicalHash(payload);
        if(previous){if(previous.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:copy(previous.data)};}
        const pending:{path:string;value:any;create:boolean}[]=[];
        const tx:ChatTransaction={get:async(name,id)=>get(name,id),set:(name,id,value)=>{pending.push({path:`${name}/${id}`,value:copy(value),create:false});},create:(name,id,value)=>{pending.push({path:`${name}/${id}`,value:copy(value),create:true});}};
        const data=await work(tx);
        const created=new Set<string>();for(const item of pending)if(item.create){assert.equal(rows.has(item.path)||created.has(item.path),false,`duplicate create ${item.path}`);created.add(item.path);}
        for(const item of pending)rows.set(item.path,item.value);rows.set(path,{fingerprint,data:copy(data)});return{replay:false,data:copy(data)};
      }finally{unlock!();}
    },
  };
  return{rows,store,service:createChatService({store,mode:'test',clock:()=>time}),advance:(ms:number)=>time+=ms,setTime:(value:number)=>time=value,entries,seed:(collection:string,id:string,value:any)=>rows.set(`${collection}/${id}`,copy(value))};
}

test('conversation is per verified customer; messages and booking references remain private',async()=>{
  const f=fixture();await f.service.load(a);await f.service.load(b);
  f.seed('kraken_bookings','booking-a',{bookingId:'booking-a',ownerUid:a.uid,mode:'test'});f.seed('kraken_bookings','booking-b',{bookingId:'booking-b',ownerUid:b.uid,mode:'test'});
  const sent=await f.service.send(a,'text-message-a',{conversationId:a.uid,text:'Fenster im Wohnzimmer',bookingId:'booking-a',locale:'de'});
  assert.equal(sent.author,'customer');assert.equal(sent.channel,'Web');assert.equal(sent.bookingId,'booking-a');assert.equal(sent.isTest,true);
  assert.equal((await f.service.load(owner,{conversationId:a.uid})).messages[0].text,sent.text);
  assert.equal((await f.service.load(b)).messages.length,0);
  await assert.rejects(f.service.load(b,{conversationId:a.uid}),{code:'NOT_FOUND'});
  await assert.rejects(f.service.send(b,'wrong-conversation',{conversationId:a.uid,text:'Forbidden'}),{code:'NOT_FOUND'});
  await assert.rejects(f.service.send(a,'wrong-booking-key',{conversationId:a.uid,text:'Forbidden',bookingId:'booking-b'}),{code:'NOT_FOUND'});
  f.seed('kraken_bookings','live-booking',{bookingId:'live-booking',ownerUid:a.uid,mode:'live'});
  await assert.rejects(f.service.send(a,'live-booking-key',{conversationId:a.uid,text:'Forbidden',bookingId:'live-booking'}),{code:'NOT_FOUND'});
  await assert.rejects(f.service.markRead(b,'wrong-read-key',{conversationId:a.uid,sequence:1}),{code:'NOT_FOUND'});
  const publicConversation=await f.store.get(C.conversations,a.uid);assert.equal('email' in publicConversation,false);assert.equal((await f.store.get(C.private,a.uid)).email,a.email);
});

test('idempotent concurrent retry writes one message, one email job and one audit; conflicting body fails',async()=>{
  const f=fixture();await f.service.load(a);const input={conversationId:a.uid,text:'Eine Nachricht'};
  const sent=await Promise.all([f.service.send(a,'same-browser-intent',input),f.service.send(a,'same-browser-intent',input)]);
  assert.deepEqual(sent[0],sent[1]);assert.equal(f.entries(chatMessagesPath(a.uid)).length,1);assert.equal(f.entries(C.email).length,1);assert.equal(f.entries(C.audit).filter(row=>row.action==='message_sent').length,1);
  await assert.rejects(f.service.send(a,'same-browser-intent',{...input,text:'Different text'}),{code:'IDEMPOTENCY_MISMATCH'});
  assert.equal(f.entries(C.email)[0].dueAt,Date.parse(sent[0].createdAt)+600000);
});

test('server rejects forged roles, HTML, long text and unknown input fields',async()=>{
  const f=fixture();await f.service.load(a);
  for(const text of ['', ' '.repeat(10), 'x'.repeat(2001),'<script>alert(1)</script>','hello\u0000world'])await assert.rejects(f.service.send(a,'invalid-text-key',{conversationId:a.uid,text}),{code:'INVALID_CHAT_TEXT'});
  await assert.rejects(f.service.send(a,'forged-role-key',{conversationId:a.uid,text:'x',author:'admin'}),{code:'INVALID_BODY'});
  await assert.rejects(f.service.send(a,'forged-channel-key',{conversationId:a.uid,text:'x',channel:'E-Mail'}),{code:'INVALID_BODY'});
  await assert.rejects(f.service.load({...a,verified:false}),{code:'SESSION_REQUIRED'});
  assert.throws(()=>createChatService({store:f.store,mode:'live'}),{code:'CHAT_TEST_ONLY'});
  assert.equal((await f.service.send(a,'literal-text-key',{conversationId:a.uid,text:'2 < 3 & 4 > 1'})).text,'2 < 3 & 4 > 1');
});

test('21st message in rolling minute is blocked across Web and E-Mail; retry consumes no new allowance',async()=>{
  const f=fixture();await f.service.load(a);
  for(let index=0;index<20;index++)await f.service.send(a,`rate-${index}-key`,{conversationId:a.uid,text:`message ${index}`},{channel:index%2?'E-Mail':'Web'});
  await f.service.send(a,'rate-0-key',{conversationId:a.uid,text:'message 0'});
  await assert.rejects(f.service.send(a,'rate-21-key',{conversationId:a.uid,text:'No'}),{code:'CHAT_RATE_LIMIT',status:429});
  assert.equal(f.entries(chatMessagesPath(a.uid)).length,20);assert.equal(f.entries(C.email).length,20);
  f.advance(60000);assert.equal((await f.service.send(a,'rate-reset-key',{conversationId:a.uid,text:'Allowed'})).sequence,21);
});

test('read cursors never lose newer unread messages or move backwards',async()=>{
  const f=fixture();await f.service.load(a);await f.service.send(a,'customer-hello-key',{conversationId:a.uid,text:'Hello'});
  let conversation=(await f.service.load(owner,{conversationId:a.uid})).conversations.find(row=>row.id===a.uid)!;assert.equal(conversation.unreadAdmin,1);assert.equal(conversation.needsReply,true);
  const first=await f.service.send(owner,'owner-first-key',{conversationId:a.uid,text:'First'}),second=await f.service.send(owner,'owner-second-key',{conversationId:a.uid,text:'Second'});
  conversation=await f.service.markRead(a,'read-first-key',{conversationId:a.uid,sequence:first.sequence});assert.equal(conversation.unreadCustomer,1);assert.equal(conversation.customerReadSequence,first.sequence);assert.equal(conversation.needsReply,false);
  await f.service.markRead(a,'read-older-key',{conversationId:a.uid,sequence:1});conversation=(await f.service.load(a)).conversations[0];assert.equal(conversation.unreadCustomer,1);assert.equal(conversation.customerReadSequence,first.sequence);
  conversation=await f.service.markRead(a,'read-latest-key',{conversationId:a.uid,sequence:second.sequence});assert.equal(conversation.unreadCustomer,0);
  await assert.rejects(f.service.markRead(a,'read-future-key',{conversationId:a.uid,sequence:99}),{code:'INVALID_READ_SEQUENCE'});
  conversation=await f.service.markRead(owner,'owner-read-key',{conversationId:a.uid,sequence:second.sequence});assert.equal(conversation.unreadAdmin,0);
});

test('all legacy TEST messages are imported once without changing originals or sending email',async()=>{
  const f=fixture();f.seed('kraken_bookings','old-test',{bookingId:'old-test',ownerUid:a.uid,mode:'test'});f.seed('kraken_bookings','old-live',{bookingId:'old-live',ownerUid:a.uid,mode:'live'});
  const original={id:'legacy-1',bookingId:'old-test',author:'customer',text:'<literal legacy text>',locale:'de',createdAt:'2026-11-01T10:00:00.000Z'};
  f.seed('kraken_dashboard_messages','legacy-1',original);f.seed('kraken_dashboard_messages','legacy-2',{...original,id:'legacy-2',author:'admin',text:'Answer',createdAt:'2026-11-02T10:00:00.000Z'});
  f.seed('kraken_dashboard_messages','never-import-live',{...original,id:'never-import-live',bookingId:'old-live'});
  await Promise.all([f.service.load(a),f.service.load(a)]);const data=await f.service.load(a);
  assert.equal(data.messages.length,2);assert.deepEqual(data.messages.map(row=>row.legacyMessageId),['legacy-1','legacy-2']);assert.equal(data.messages[0].createdAt,original.createdAt);assert.equal(data.messages[0].text,original.text);
  assert.deepEqual(await f.store.get('kraken_dashboard_messages','legacy-1'),original);assert.equal(f.entries(C.email).length,0);assert.equal(data.conversations[0].unreadCustomer,0);assert.equal(data.conversations[0].unreadAdmin,0);
  assert.equal((await f.service.send(a,'new-after-history',{conversationId:a.uid,text:'New'})).sequence,3);
});

test('invalid legacy records fail migration visibly rather than disappearing',async()=>{
  const f=fixture();f.seed('kraken_bookings','old-test',{bookingId:'old-test',ownerUid:a.uid,mode:'test'});f.seed('kraken_dashboard_messages','bad',{id:'bad',bookingId:'old-test',author:'customer',text:'Keep original',createdAt:'bad-date'});
  await assert.rejects(f.service.load(a),{code:'CHAT_LEGACY_REVIEW_REQUIRED'});assert.equal((await f.store.get(C.conversations,a.uid)).historyImported,false);assert.equal(f.entries('kraken_dashboard_messages').length,1);
});

test('message history uses cursor pagination without losing or duplicating messages',async()=>{
  const f=fixture();await f.service.load(a);
  for(let index=0;index<200;index++){await f.service.send(a,`page-message-${index}`,{conversationId:a.uid,text:`Text ${index}`});f.advance(4000);}
  const first=await f.service.load(a),seen=[...first.messages];assert.equal(first.messages.length,30);assert.equal(first.hasMore,true);
  let page=first,pages=1;
  while(page.hasMore){assert.ok(pages<8);page=await f.service.load(a,{before:page.nextBefore!});assert.ok(page.messages.length<=30);seen.push(...page.messages);pages++;}
  assert.equal(pages,7);assert.equal(page.messages.length,20);assert.equal(seen.length,200);assert.equal(new Set(seen.map(row=>row.sequence)).size,200);
  assert.deepEqual(seen.map(row=>row.sequence).sort((x,y)=>x-y),Array.from({length:200},(_,index)=>index+1));
});

test('reply IDs resolve only inside the authorized conversation and never trust a browser quote',async()=>{
  const f=fixture();await f.service.load(a);await f.service.load(b);
  const originalText='x'.repeat(239)+'😀 more source text';
  const original=await f.service.send(a,'quote-source-a',{conversationId:a.uid,text:originalText});
  await f.service.send(b,'quote-source-b-one',{conversationId:b.uid,text:'Private B first'});
  const other=await f.service.send(b,'quote-source-b-two',{conversationId:b.uid,text:'Private B second'});
  await assert.rejects(f.service.send(a,'cross-quote-key',{conversationId:a.uid,text:'Do not expose B',replyToMessageId:other.id}),{code:'NOT_FOUND'});
  assert.equal(f.entries(chatMessagesPath(a.uid)).length,1);
  await assert.rejects(f.service.send(a,'forged-quote-key',{conversationId:a.uid,text:'No',replyTo:{id:original.id,text:'forged',author:'admin'}}),{code:'INVALID_BODY'});
  for(const replyToMessageId of['','../private',null,42])await assert.rejects(f.service.send(a,'bad-quote-id',{conversationId:a.uid,text:'No',replyToMessageId}),{code:'INVALID_CHAT_INPUT'});
  const input={conversationId:a.uid,text:'Confirmed',replyToMessageId:original.id};
  const replies=await Promise.all([f.service.send(owner,'same-quote-intent',input),f.service.send(owner,'same-quote-intent',input)]);
  assert.deepEqual(replies[0],replies[1]);
  assert.deepEqual(replies[0].replyTo,{id:original.id,text:'x'.repeat(239),author:'customer',channel:'Web'});
  assert.equal(f.entries(chatMessagesPath(a.uid)).length,2);assert.equal(f.entries(C.email).filter(row=>row.conversationId===a.uid).length,2);
  await assert.rejects(f.service.send(owner,'same-quote-intent',{...input,replyToMessageId:replies[0].id}),{code:'IDEMPOTENCY_MISMATCH'});
  f.seed(chatMessagesPath(a.uid),original.id,{...original,text:'Changed later by a test fixture'});
  const loaded=(await f.service.load(a)).messages.find(message=>message.id===replies[0].id)!;
  assert.equal(loaded.replyTo?.text,'x'.repeat(239));
  f.seed(chatMessagesPath(a.uid),'tampered-quote',{...original,id:'tampered-quote',ownerUid:b.uid});
  await assert.rejects(f.service.send(owner,'tampered-source-key',{conversationId:a.uid,text:'No',replyToMessageId:'tampered-quote'}),{code:'NOT_FOUND'});
});

test('read timestamps are server observations of advancing cursors, never retry or stale read times',async()=>{
  const f=fixture();await f.service.load(a);
  const first=await f.service.send(owner,'timestamp-owner-first',{conversationId:a.uid,text:'First'});
  assert.equal((await f.store.get(C.conversations,a.uid)).lastAuthor,'admin');
  f.advance(1000);const read=await f.service.markRead(a,'timestamp-customer-read',{conversationId:a.uid,sequence:first.sequence});
  assert.equal(read.customerReadAt,'2026-12-03T10:00:01.000Z');assert.equal(read.adminReadAt,undefined);
  f.advance(5000);
  assert.equal((await f.service.markRead(a,'timestamp-customer-same',{conversationId:a.uid,sequence:first.sequence})).customerReadAt,read.customerReadAt);
  assert.equal((await f.service.markRead(a,'timestamp-customer-stale',{conversationId:a.uid,sequence:0})).customerReadAt,read.customerReadAt);
  const second=await f.service.send(a,'timestamp-customer-second',{conversationId:a.uid,text:'Reply'});
  assert.equal((await f.store.get(C.conversations,a.uid)).lastAuthor,'customer');
  f.advance(1000);const ownerRead=await f.service.markRead(owner,'timestamp-owner-read',{conversationId:a.uid,sequence:second.sequence});
  assert.equal(ownerRead.adminReadAt,'2026-12-03T10:00:07.000Z');assert.equal(ownerRead.customerReadAt,read.customerReadAt);
  await assert.rejects(f.service.markRead(a,'timestamp-forged-read',{conversationId:a.uid,sequence:second.sequence,customerReadAt:'2000-01-01T00:00:00Z'}),{code:'INVALID_BODY'});
});

test('after-hours auto notice follows Zurich time and appears once per day; no system email job',async()=>{
  const f=fixture(Date.parse('2026-12-03T18:00:00Z'));await f.service.load(a);
  await f.service.send(a,'night-message-one',{conversationId:a.uid,text:'Hello',locale:'fr'});await f.service.send(a,'night-message-two',{conversationId:a.uid,text:'Again',locale:'fr'});
  const data=await f.service.load(a),automatic=data.messages.filter(row=>row.author==='system');assert.equal(automatic.length,1);assert.match(automatic[0].text,/09:00/);assert.match(automatic[0].text,/Merci/);assert.equal(f.entries(C.email).length,2);
  f.setTime(Date.parse('2026-12-04T08:00:00Z'));await f.service.send(a,'morning-message-key',{conversationId:a.uid,text:'Open now'});assert.equal((await f.service.load(a)).messages.filter(row=>row.author==='system').length,1);
});

test('email preferences and response-time/quick replies are authorized and server persisted',async()=>{
  const f=fixture();await f.service.load(a);assert.deepEqual(await f.service.preferences(a,'mute-email-key',{emailNotifications:false}),{emailNotifications:false});assert.equal((await f.service.load(a)).preferences.emailNotifications,false);
  await assert.rejects(f.service.settings(a,'forbidden-settings',{responseTime:'5 Minuten',quickReplies:[]}),{code:'FORBIDDEN'});
  assert.deepEqual(await f.service.settings(owner,'owner-settings-key',{responseTime:'',quickReplies:['Vielen Dank.']}),{responseTime:'',quickReplies:['Vielen Dank.']});assert.equal((await f.service.load(a)).settings.responseTime,'');
});

test('verified profile email A to B to A restores the current private recipient without replaying stale synchronization',async()=>{
  const f=fixture();await f.service.load(a);
  const changed={...a,email:'replacement-a@example.test',name:'TEST Updated A'};
  await f.service.load(changed);assert.equal((await f.store.get(C.private,a.uid)).email,changed.email);assert.equal((await f.service.load(changed)).conversations[0].name,changed.name);
  await f.service.load(a);const restored=await f.store.get(C.private,a.uid);
  assert.equal(restored.email,a.email);assert.equal(restored.name,a.name);assert.equal((await f.service.load(a)).conversations[0].name,a.name);
  // Sending performs another fresh observation; an older profile operation can never
  // redirect the newly queued notification to the previously used TEST mailbox.
  await f.service.send(a,'restored-profile-message',{conversationId:a.uid,text:'Current verified profile'});
  assert.equal((await f.store.get(C.private,a.uid)).email,a.email);
});

async function invoke(handler:any,path:string,{method='GET',body={},headers={},query={}}:any={}){
  const normalized:any=Object.fromEntries(Object.entries({Authorization:'Bearer synthetic.firebase.token.long-enough',Origin:'http://localhost:4197','Content-Type':'application/json','Idempotency-Key':'isolated-handler-key',...headers}).map(([key,value])=>[key.toLowerCase(),value]));
  const res:any={statusCode:200,headers:{},set(value:any){Object.assign(this.headers,value);return this;},status(value:number){this.statusCode=value;return this;},json(value:any){this.body=value;return this;}};
  await handler({path,method,body,query,get:(key:string)=>normalized[key.toLowerCase()],is:()=>normalized['content-type']==='application/json'},res,()=>{res.next=true;});return res;
}
test('HTTP verifies revoked tokens, email verification, origin, CSRF, JSON and idempotency; no role input is trusted',async()=>{
  const f=fixture();let verified=true,revokedFlag=false,capture=true;
  const handler=createChatHandler({getRuntime:async()=>({chat:f.service,mode:'test',origin:'http://localhost:4197'}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{revokedFlag=revoked;return{uid:a.uid,email:a.email,name:a.name,email_verified:verified,admin:false};}}),validCapture:()=>capture});
  assert.equal((await invoke(handler,'/api/kraken-dashboard/chat')).statusCode,200);assert.equal(revokedFlag,true);
  const input={method:'POST',body:{conversationId:a.uid,text:'Safe'}};
  assert.equal((await invoke(handler,'/api/kraken-dashboard/chat/messages',{...input,headers:{Origin:'http://evil.test'}})).statusCode,403);
  capture=false;assert.equal((await invoke(handler,'/api/kraken-dashboard/chat/messages',input)).statusCode,403);capture=true;
  assert.equal((await invoke(handler,'/api/kraken-dashboard/chat/messages',{...input,headers:{'Idempotency-Key':'bad'}})).statusCode,400);
  assert.equal((await invoke(handler,'/api/kraken-dashboard/chat/messages',{...input,headers:{'Content-Type':'text/plain'}})).statusCode,415);
  assert.equal((await invoke(handler,'/api/kraken-dashboard/chat/messages',{...input,body:{...input.body,admin:true}})).statusCode,400);
  verified=false;assert.equal((await invoke(handler,'/api/kraken-dashboard/chat')).statusCode,403);verified=true;
  const sent=await invoke(handler,'/api/kraken-dashboard/chat/messages',input);assert.equal(sent.statusCode,200);assert.equal(sent.body.data.author,'customer');assert.equal(sent.headers['Cache-Control'],'private, no-store');
  assert.equal((await invoke(handler,'/api/elsewhere')).next,true);
  const disabled=createChatHandler({getRuntime:async()=>({chat:f.service,mode:'live',origin:'http://localhost:4197'}),getAuth:async()=>{throw Error('must not authenticate');},validCapture:()=>true});assert.equal((await invoke(disabled,'/api/kraken-dashboard/chat')).statusCode,503);
});
