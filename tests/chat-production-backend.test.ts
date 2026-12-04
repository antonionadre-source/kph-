import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readChatProductionServerConfig,isChatProductionServerConfig,CHAT_PRODUCTION_PROJECT,CHAT_PRODUCTION_DATABASE,CHAT_PRODUCTION_ORIGIN,CHAT_PRODUCTION_SUPABASE_URL} from '../server/chat-production-config.ts';
import {createChatProductionAuth,createConnectedChatHandlers,createProductionChatCustomerResolver} from '../server/chat-production-runtime.ts';
import {createChatService} from '../server/chat-service.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore,type ChatTransaction} from '../server/chat-store.ts';
import {CHAT_MAIL_JOBS,type ChatEmailStore,notificationJobForMessage} from '../server/chat-email.ts';
import {createChatProductionEmailRuntime} from '../server/chat-production-email.ts';
import {readChatMediaConfig} from '../server/chat-media-config.ts';
import {createChatSupabaseStorage,chatMediaObjectRevision} from '../server/chat-media-supabase.ts';
import {createChatMediaService} from '../server/chat-media-service.ts';
import {createChatMaintenanceRoutes} from '../server/chat-maintenance.ts';
import {runChatProductionMaintenance} from '../infra/chat-production-runner/worker.ts';

const env={KRAKEN_CHAT_PRODUCTION_ENABLED:'true',VERCEL_ENV:'production',BOOKING_FIREBASE_PROJECT_ID:CHAT_PRODUCTION_PROJECT,BOOKING_FIREBASE_DATABASE_ID:CHAT_PRODUCTION_DATABASE,APP_URL:CHAT_PRODUCTION_ORIGIN,BOOKING_ENABLED:'true',PAYREXX_MODE:'live',BOOKING_TOKEN_SECRET:'b'.repeat(48)};
const config=()=>readChatProductionServerConfig(env)!;
const a={uid:'alice',email:'alice@example.test',name:'Alice',verified:true,admin:false,locale:'es'};
const b={...a,uid:'bob',email:'bob@example.test'};
const owner={...a,uid:'owner',email:'antonionadre2@gmail.com',admin:true};
const copy=<T>(value:T):T=>structuredClone(value);
function fixture(){
 let time=Date.parse('2026-12-04T12:00:00Z');const rows=new Map<string,any>();
 const entries=(c:string)=>[...rows].filter(([path])=>path.startsWith(c+'/')&&!path.slice(c.length+1).includes('/')).map(([,value])=>copy(value));
 const get=async(c:string,id:string)=>copy(rows.get(c+'/'+id)||null),put=(c:string,id:string,value:any)=>rows.set(c+'/'+id,copy(value));
 const transact=async(...args:any[])=>{const work=args.at(-1),pending:any[]=[];const tx:ChatTransaction={get,set:(c,id,value)=>pending.push([c,id,value]),create:(c,id,value)=>{assert.ok(!rows.has(c+'/'+id));pending.push([c,id,value]);}};const data=await work(tx);for(const[c,id,v]of pending)put(c,id,v);return args.length===1?data:{replay:false,data};};
 const store:ChatStore={get,conversations:async()=>entries(C.conversations),messages:async(uid,before)=>entries(chatMessagesPath(uid)).filter(row=>before===undefined||row.sequence<before).sort((x,y)=>y.sequence-x.sequence).slice(0,31),legacyMessages:async()=>[],transact};
 const emailStore:ChatEmailStore={get,transact,due:async(now,limit)=>entries(CHAT_MAIL_JOBS).filter(row=>row.status==='queued'&&row.dueAt<=now).slice(0,limit),pendingOwner:async limit=>entries(CHAT_MAIL_JOBS).filter(row=>row.status==='queued'&&row.audience==='owner').slice(0,limit)};
 const production=config(),service=createChatService({store,mode:'live',productionConfig:production,clock:()=>time});
 const sends:any[]=[];let personEmail=a.email,nextError:any;
 const mail=createChatProductionEmailRuntime({config:production,db:{projectId:CHAT_PRODUCTION_PROJECT,databaseId:CHAT_PRODUCTION_DATABASE}as any,auth:{getUser:async uid=>({uid,email:personEmail,emailVerified:true,disabled:false})},sendEmail:async value=>{if(nextError)throw nextError;sends.push(value);return{id:crypto.randomUUID()};},env:{...env,KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED:'true',KRAKEN_CHAT_PRODUCTION_OWNER_EMAIL:owner.email,BOOKING_EMAIL_FROM:'Kraken PFM <kai@krakenpfm.ch>',KRAKEN_CHAT_PRODUCTION_EMAIL_CRON_SECRET:'m'.repeat(48)},clock:()=>time,store:emailStore});
 return{rows,put,get,entries,store,service,production,mail,sends,advance:(n:number)=>time+=n,setPersonEmail:(email:string)=>personEmail=email,setError:(value:any)=>nextError=value};
}

test('production opt-in pins project, database and origin and rejects TEST, previews, emulators and forged capability',()=>{
 assert.equal(readChatProductionServerConfig({}),null);
 for(const patch of[{VERCEL_ENV:'preview'},{BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test'},{BOOKING_FIREBASE_DATABASE_ID:'(default)'},{APP_URL:'https://evil.example'},{PAYREXX_MODE:'test'},{KRAKEN_CHAT_TEST_ENABLED:'true'},{FIRESTORE_EMULATOR_HOST:'localhost:8189'}])assert.throws(()=>readChatProductionServerConfig({...env,...patch}),{code:'CHAT_PRODUCTION_CONFIGURATION_REQUIRED'});
 const c=config();assert.equal(isChatProductionServerConfig(c),true);assert.equal(isChatProductionServerConfig({...c}),false);
 assert.throws(()=>createChatService({store:{}as any,mode:'live',productionConfig:{...c}}),{code:'CHAT_TEST_ONLY'});
});
test('production auth validates revocation, fresh verified identity and current administrator rights',async()=>{
 let fresh:any={uid:'alice',email:a.email,emailVerified:true,disabled:false,customClaims:{admin:false}};
 const auth=createChatProductionAuth({verifyIdToken:async(_t:string,revoked:boolean)=>{assert.equal(revoked,true);return{uid:'alice',email:a.email,email_verified:true,admin:true};},getUser:async()=>fresh});
 assert.equal((await auth.verifyIdToken('token',true)).admin,false);
 await assert.rejects(auth.verifyIdToken('token',false),{code:'SESSION_REQUIRED'});
 fresh={...fresh,email:'changed@example.test'};await assert.rejects(auth.verifyIdToken('token',true),{code:'SESSION_REQUIRED'});
 fresh={...fresh,email:a.email,emailVerified:false};await assert.rejects(auth.verifyIdToken('token',true),{code:'SESSION_REQUIRED'});
});
test('live messages and alerts use live records and reject other clients, TEST bookings and TEST replies',async()=>{
 const f=fixture();await f.service.load(a);await f.service.load(b);
 f.put('kraken_bookings','live-job',{bookingId:'live-job',ownerUid:a.uid,mode:'live'});
 f.put('kraken_bookings','test-job',{bookingId:'test-job',ownerUid:a.uid,mode:'test'});
 const sent=await f.service.send(a,'live-message',{conversationId:a.uid,text:'Hola',bookingId:'live-job'});
 assert.equal(sent.isTest,false);assert.equal(f.entries(C.email)[0].isTest,false);assert.equal(f.entries(C.private).every(row=>row.isTest===false),true);
 await assert.rejects(f.service.load(b,{conversationId:a.uid}),{code:'NOT_FOUND'});
 await assert.rejects(f.service.send(a,'reject-test-booking',{conversationId:a.uid,text:'x',bookingId:'test-job'}),{code:'NOT_FOUND'});
 f.put(chatMessagesPath(a.uid),'test-message',{...sent,id:'test-message',isTest:true});
 await assert.rejects(f.service.send(a,'reject-test-reply',{conversationId:a.uid,text:'x',replyToMessageId:'test-message'}),{code:'NOT_FOUND'});
 f.put(C.conversations,'test-customer',{id:'test-customer',ownerUid:'test-customer',isTest:true});
 assert.equal((await f.service.load(owner)).conversations.some(row=>row.isTest),false);
});
test('production photos require a separate private project and reject TEST bucket, TEST project and copied config',async()=>{
 const c=config(),e={...env,KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_SUPABASE_URL:CHAT_PRODUCTION_SUPABASE_URL,KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'s'.repeat(32),KRAKEN_CHAT_MEDIA_SECRET:'p'.repeat(48),KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-production'};
 const mediaConfig=readChatMediaConfig(e,c)!;assert.equal(mediaConfig.isTest,false);assert.equal(mediaConfig.supabaseUrl,'https://tuehmtwzwcgptcdhwfok.supabase.co');
 for(const patch of[{KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-test'},{KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://utiwuwuprsrmaktciklx.supabase.co'},{KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co'}])assert.throws(()=>readChatMediaConfig({...e,...patch},c));
 assert.throws(()=>readChatMediaConfig(e,{...c}),{code:'CHAT_MEDIA_TEST_ONLY'});
 const f=fixture();await f.service.load(a);const media=createChatMediaService({store:f.store,storage:{}as any,config:mediaConfig});
 const reserved=await media.reserve(a,'reserve-prod-photo',{conversationId:a.uid,files:[{bytes:100,type:'image/jpeg'}]});assert.equal((await f.get('kraken_chat_media',reserved[0].id)).isTest,false);
 await assert.rejects(media.access(b,reserved[0].id),{code:'NOT_FOUND'});
 assert.throws(()=>createChatMediaService({store:f.store,storage:{}as any,config:{...mediaConfig}}),{code:'CHAT_MEDIA_CONFIGURATION_REQUIRED'});
});
test('production notifications wait ten minutes, preserve language and link, reply to Kraken inbox and never create TEST reply routes',async()=>{
 const f=fixture();await f.service.load(a);await f.service.send(owner,'owner-reply',{conversationId:a.uid,text:'Mensaje para Alice',locale:'de'});
 f.advance(599999);assert.equal((await f.mail.service.runDue()).sent,0);f.advance(1);assert.equal((await f.mail.service.runDue()).sent,1);
 assert.equal(f.sends[0].to,a.email);assert.equal(f.sends[0].replyTo,'kai@krakenpfm.ch');assert.match(f.sends[0].subject,/Nuevo mensaje/);assert.doesNotMatch(f.sends[0].subject,/TEST/);assert.match(f.sends[0].text,/https:\/\/krakenpfm.ch\/es\/dashboard/);assert.match(f.sends[0].text,/09:00–19:00/);
 assert.equal(f.entries('kraken_chat_reply_routes').length,0);assert.equal((await f.mail.service.runDue()).sent,0);assert.equal(f.sends.length,1);
});
test('read messages and changed verified email cancel alerts before any send; unknown outcomes never retry',async()=>{
 const f=fixture();await f.service.load(a);const sent=await f.service.send(owner,'owner-reply',{conversationId:a.uid,text:'Private'});
 await f.service.markRead(a,'read-reply',{conversationId:a.uid,sequence:sent.sequence});f.advance(600000);assert.equal((await f.mail.service.runDue()).sent,0);assert.equal(f.entries(C.email)[0].status,'cancelled');
 await f.service.send(owner,'second-reply',{conversationId:a.uid,text:'Second'});f.setPersonEmail('new@example.test');f.advance(600000);await f.mail.service.runDue();assert.equal(f.sends.length,0);
 f.setPersonEmail(a.email);await f.service.send(owner,'third-reply',{conversationId:a.uid,text:'Third'});f.advance(600000);f.setError(new Error('network uncertain'));assert.equal((await f.mail.service.runDue()).unknown,1);assert.equal(f.entries(C.email).at(-1).status,'unknown');await f.mail.service.runDue();assert.equal(f.sends.length,0);
});
test('production worker pins canonical destination, checks production response and never follows redirects',async()=>{
 const secret='w'.repeat(48),requests:Request[]=[];
 const result=await runChatProductionMaintenance({KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET:secret},{fetcher:async(request:any)=>{requests.push(request);return Response.json({data:{environment:'production',email:'ok',media:'ok',whatsapp:'disabled'}});}});
 assert.deepEqual(result,{checked:2,disabled:1});assert.equal(requests[0].url,CHAT_PRODUCTION_ORIGIN+'/api/kraken-dashboard/chat/maintenance');assert.equal(requests[0].redirect,'manual');assert.ok(requests[0].headers.get('X-Kraken-Runner-Signature'));
 await assert.rejects(runChatProductionMaintenance({KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET:secret},{fetcher:async()=>Response.json({data:{environment:'connected-test',email:'ok',media:'ok',whatsapp:'disabled'}})}));
});
test('production scheduler rejects unsigned calls before providers and uses a separate secret',async()=>{
 let runs=0;
 const r=createChatMaintenanceRoutes({config:config(),env:{...env,KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED:'true',KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET:'r'.repeat(48)},claimInvocation:async()=>true,runEmail:async()=>{runs++;}});
 const res:any={statusCode:0,set(){return this;},status(n:number){this.statusCode=n;return this;},json(v:any){return v;}};
 await r.handler({method:'POST',get:()=>undefined}as any,res,()=>{});assert.equal(res.statusCode,401);assert.equal(runs,0);
});
test('production resolver reuses existing Firebase runtime and fails closed for another database without touching payments',async()=>{
 const provider={app:{options:{projectId:CHAT_PRODUCTION_PROJECT}},getUser:async(uid:string)=>({uid,email:a.email,emailVerified:true}),verifyIdToken:async()=>({uid:a.uid,email:a.email,email_verified:true})};
 const booking={service:{},mode:'live',origin:CHAT_PRODUCTION_ORIGIN,secret:env.BOOKING_TOKEN_SECRET,db:{projectId:CHAT_PRODUCTION_PROJECT,databaseId:CHAT_PRODUCTION_DATABASE}};
 let authCalls=0;
 const connected=createConnectedChatHandlers({env,getBookingRuntime:async()=>booking,getFirebaseAuth:async()=>{authCalls++;return provider;}});
 const runtime=await connected.getRuntime();assert.equal(runtime.mode,'live');assert.equal(runtime.db,booking.db);assert.equal(runtime.config,connected.config);assert.equal(runtime.media,null);assert.equal(authCalls,1);
 assert.equal(await connected.getRuntime(),runtime);assert.equal(authCalls,1);
 const wrong=createConnectedChatHandlers({env,getBookingRuntime:async()=>({...booking,db:{...booking.db,databaseId:'(default)'}}),getFirebaseAuth:async()=>{throw Error('must not read foreign identity');}});
 await assert.rejects(wrong.getRuntime(),{code:'CHAT_PRODUCTION_DATABASE_MISMATCH'});
});

test('owner digests never include a newer message before its own ten-minute delay',async()=>{
 const f=fixture();await f.service.load(a);await f.service.send(a,'first-owner-alert',{conversationId:a.uid,text:'First'});
 f.advance(300000);await f.service.send(a,'second-owner-alert',{conversationId:a.uid,text:'Second'});
 f.advance(300000);assert.equal((await f.mail.service.runDue()).sent,1);assert.equal(f.sends[0].to,owner.email);assert.match(f.sends[0].text,/First/);assert.doesNotMatch(f.sends[0].text,/Second/);
 assert.equal(f.entries(C.email).filter(row=>row.status==='queued').length,1);
 f.advance(300000);assert.equal((await f.mail.service.runDue()).sent,0);f.advance(300000);assert.equal((await f.mail.service.runDue()).sent,1);assert.match(f.sends[1].text,/Second/);
});

test('production storage requires production metadata and the exact Firebase project even inside its private bucket',async()=>{
 const c=config(),bucket='kraken-chat-private-production',media=readChatMediaConfig({...env,KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_SUPABASE_URL:CHAT_PRODUCTION_SUPABASE_URL,KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'s'.repeat(32),KRAKEN_CHAT_MEDIA_SECRET:'p'.repeat(48),KRAKEN_CHAT_MEDIA_BUCKET:bucket},c)!;
 const path='chat/alice/'+'a'.repeat(32)+'/full.jpg',sha='b'.repeat(64),nonce='c'.repeat(64),revision=chatMediaObjectRevision(path,nonce,sha);
 let metadata:any={environment:'kraken-chat-production',project_id:CHAT_PRODUCTION_PROJECT,sha256:sha,nonce_hash:nonce,revision};
 const adapter=createChatSupabaseStorage(media,async(url:any)=>String(url).includes('/bucket/')?Response.json({id:bucket,public:false,file_size_limit:3670016,allowed_mime_types:['image/jpeg']}):Response.json({bucket_id:bucket,name:path,size:100,content_type:'image/jpeg',metadata}));
 assert.equal((await adapter.stat(path))?.generation,revision);
 metadata={...metadata,environment:'kraken-chat-test'};await assert.rejects(adapter.stat(path),{code:'CHAT_MEDIA_OBJECT_INVALID'});
 metadata={...metadata,environment:'kraken-chat-production',project_id:'kraken-chat-test'};await assert.rejects(adapter.stat(path),{code:'CHAT_MEDIA_OBJECT_INVALID'});
});
test('an exhausted maintenance budget leaves email jobs queued without starting provider work',async()=>{
 const f=fixture();await f.service.load(a);await f.service.send(owner,'budget-reply',{conversationId:a.uid,text:'Keep queued'});f.advance(600000);
 assert.equal((await f.mail.service.runDue(50,0)).sent,0);assert.equal(f.sends.length,0);assert.equal(f.entries(C.email)[0].status,'queued');assert.equal((await f.mail.service.runDue()).sent,1);
});

test('staff can initialize an existing verified Kraken customer and import history once without sending historical alerts',async()=>{
 const f=fixture(),lookups:string[]=[];
 f.put('kraken_dashboard_profiles',a.uid,{id:a.uid,email:a.email,name:a.name,locale:'es',isTest:false});
 const resolver=createProductionChatCustomerResolver(f.store,{getUser:async uid=>{lookups.push(uid);return{uid,email:a.email,emailVerified:true,disabled:false};}});
 f.store.legacyMessages=async()=>[{id:'legacy-before-chat',text:'Original message',bookingId:'live-booking',author:'customer',createdAt:'2026-12-03T12:00:00.000Z',locale:'es'}];
 const service=createChatService({store:f.store,mode:'live',productionConfig:f.production,resolveCustomer:resolver});
 assert.equal(f.entries(C.conversations).length,0);
 const first=await service.load(owner,{conversationId:a.uid});assert.equal(first.messages.length,1);assert.equal(first.messages[0].text,'Original message');assert.equal(first.messages[0].isTest,false);assert.equal(f.entries(C.email).length,0);
 const actions=f.entries(C.audit).filter(row=>['conversation_created','legacy_imported'].includes(row.action));assert.equal(actions.length,2);assert.equal(actions.every(row=>row.actorUid===owner.uid),true);
 await service.load(owner,{conversationId:a.uid});assert.equal(f.entries(chatMessagesPath(a.uid)).length,1);assert.deepEqual(lookups,[a.uid]);
 await service.send(owner,'staff-first-live-reply',{conversationId:a.uid,text:'We are here'});assert.equal(f.entries(C.email).length,1);
 await assert.rejects(service.load(owner,{conversationId:b.uid}),{code:'NOT_FOUND'});assert.deepEqual(lookups,[a.uid]);
});
test('staff selection cannot adopt TEST profiles, another app Firebase user, changed email or another staff member',async()=>{
 const f=fixture();let calls=0,person:any={uid:a.uid,email:a.email,emailVerified:true,disabled:false};
 const resolver=createProductionChatCustomerResolver(f.store,{getUser:async()=>{calls++;return person;}});
 await assert.rejects(resolver(a.uid),{code:'NOT_FOUND'});assert.equal(calls,0);
 f.put('kraken_dashboard_profiles',a.uid,{id:a.uid,email:a.email,isTest:true});await assert.rejects(resolver(a.uid),{code:'NOT_FOUND'});assert.equal(calls,0);
 f.put('kraken_dashboard_profiles',a.uid,{id:a.uid,email:a.email,isTest:false});person={...person,email:'changed@example.test'};await assert.rejects(resolver(a.uid),{code:'NOT_FOUND'});
 person={...person,email:a.email,customClaims:{admin:true}};await assert.rejects(resolver(a.uid),{code:'NOT_FOUND'});
});

test('an interrupted admin initialization resumes partial history on retry without client login, duplicates or historical alerts',async()=>{
 const f=fixture(),lookups:string[]=[];
 f.put('kraken_dashboard_profiles',a.uid,{id:a.uid,email:a.email,name:a.name,locale:'es',isTest:false});
 const resolver=createProductionChatCustomerResolver(f.store,{getUser:async uid=>{lookups.push(uid);return{uid,email:a.email,emailVerified:true,disabled:false};}});
 f.store.legacyMessages=async()=>[
  {id:'legacy-one',text:'First old message',bookingId:'live-booking',author:'customer',createdAt:'2026-12-02T12:00:00.000Z',locale:'es'},
  {id:'legacy-two',text:'Second old message',bookingId:'live-booking',author:'admin',createdAt:'2026-12-03T12:00:00.000Z',locale:'es'},
 ];
 const completed=new Map<string,any>(),transact=f.store.transact.bind(f.store);let interrupted=false;
 f.store.transact=async(actor,operation,key,payload,work)=>{
  const scope=JSON.stringify([actor,operation,key]);if(completed.has(scope))return{replay:true,data:copy(completed.get(scope))};
  if(operation==='legacy-message'&&payload.legacyMessageId==='legacy-two'&&!interrupted){interrupted=true;throw Error('synthetic interrupted import');}
  const result=await transact(actor,operation,key,payload,work);completed.set(scope,copy(result.data));return result;
 };
 const service=createChatService({store:f.store,mode:'live',productionConfig:f.production,resolveCustomer:resolver});
 await assert.rejects(service.load(owner,{conversationId:a.uid}),/synthetic interrupted import/);
 assert.equal((await f.get(C.conversations,a.uid)).historyImported,false);assert.equal(f.entries(chatMessagesPath(a.uid)).length,1);
 const resumed=await service.load(owner,{conversationId:a.uid});assert.equal(resumed.messages.length,2);assert.deepEqual(resumed.messages.map(row=>row.text),['First old message','Second old message']);
 assert.equal((await f.get(C.conversations,a.uid)).historyImported,true);assert.deepEqual(lookups,[a.uid,a.uid]);assert.equal(f.entries(C.email).length,0);
 await service.load(owner,{conversationId:a.uid});assert.deepEqual(lookups,[a.uid,a.uid]);assert.equal(f.entries(chatMessagesPath(a.uid)).length,2);
 const imported=f.entries(C.audit).filter(row=>row.action==='legacy_imported');assert.equal(imported.length,2);assert.equal(imported.every(row=>row.actorUid===owner.uid),true);
});
