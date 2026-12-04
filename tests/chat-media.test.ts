import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {canonicalHash,DashboardError} from '../server/dashboard-domain.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore,type ChatTransaction} from '../server/chat-store.ts';
import {createChatService} from '../server/chat-service.ts';
import {createChatMediaService,CHAT_MEDIA_COLLECTIONS as M,chatPhotoRetentionDeadline,type ChatMediaStorage} from '../server/chat-media-service.ts';
import {CHAT_MEDIA_MAX_BYTES,readChatMediaConfig,signChatMediaToken,verifyChatMediaToken} from '../server/chat-media-config.ts';
import {createChatMediaRoutes} from '../server/chat-media-routes.ts';
import {validChatMessage,validChatPhotoReference,createChatClient} from '../src/chat/client.ts';
import type {DashboardActor} from '../server/dashboard-service.ts';

const a:DashboardActor={uid:'client-a',email:'a@example.test',name:'Client A',verified:true,admin:false,locale:'de'};
const b:DashboardActor={...a,uid:'client-b',email:'b@example.test'};
const owner:DashboardActor={...a,uid:'owner',email:'antonionadre2@gmail.com',admin:true};
const secret='a'.repeat(48),origin='https://kpfm-chat-test-20261203.vercel.app';
const env={KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'s'.repeat(32),KRAKEN_CHAT_MEDIA_SECRET:secret,KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-test',VERCEL_ENV:'preview'};
const freshConfig=()=>readChatMediaConfig(env,{projectId:'kraken-chat-test',origin})!;
const clone=<T>(v:T):T=>structuredClone(v);
function fixture(){
 let time=Date.parse('2026-12-04T12:00:00Z'),lock=Promise.resolve(),nextGeneration=1;
 const rows=new Map<string,any>(),objects=new Map<string,{data:Buffer;generation:string;mime:string;sha256:string}>();
 const get=(c:string,id:string)=>clone(rows.get(c+'/'+id)||null);
 const entries=(c:string)=>[...rows].filter(([path])=>path.startsWith(c+'/')&&!path.slice(c.length+1).includes('/')).map(([,v])=>clone(v));
 const store:ChatStore={get:async(c,id)=>get(c,id),conversations:async()=>entries(C.conversations),messages:async(uid,before)=>entries(chatMessagesPath(uid)).filter(m=>!before||m.sequence<before).sort((x,y)=>y.sequence-x.sequence).slice(0,31),legacyMessages:async()=>[],mediaCandidates:async(now,limit)=>entries(M.media).filter(row=>row.sweepAt<=now).sort((a,b)=>a.sweepAt-b.sweepAt).slice(0,limit),propertyMedia:async(propertyId)=>entries(M.media).filter(row=>row.propertyId===propertyId),
  async transact(actor,operation,key,payload,work){let release:()=>void;const prev=lock;lock=new Promise(resolve=>release=resolve);await prev;try{const path=C.operations+'/'+canonicalHash({actor,operation,key}),p=rows.get(path),fingerprint=canonicalHash(payload);if(p){if(p.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:clone(p.data)};}
   const writes:{path:string;value:any;create?:boolean}[]=[];const tx:ChatTransaction={get:async(c,id)=>get(c,id),set:(c,id,value)=>writes.push({path:c+'/'+id,value:clone(value)}),create:(c,id,value)=>writes.push({path:c+'/'+id,value:clone(value),create:true})};const data=await work(tx);for(const w of writes){if(w.create)assert.ok(!rows.has(w.path));rows.set(w.path,w.value);}rows.set(path,{fingerprint,data:clone(data)});return{replay:false,data:clone(data)};}finally{release!();}}
 };
 const storage:ChatMediaStorage={
  async stat(path,generation){const item=objects.get(path);return item&&(!generation||item.generation===generation)?{bytes:item.data.length,mime:item.mime,sha256:item.sha256,generation:item.generation}:null;},
  async read(path,generation){const item=objects.get(path);if(!item||item.generation!==generation)throw new Error('missing');return item.data;},
  async remove(path,generation){const item=objects.get(path);if(item&&(!generation||item.generation===generation))objects.delete(path);},
  async copy(source,path,generation){const item=objects.get(source);if(!item||item.generation!==generation)throw new Error('missing');const old=objects.get(path);if(old)return{generation:old.generation};const copy={...item,generation:canonicalHash({ordinal:nextGeneration++})};objects.set(path,copy);return{generation:copy.generation};},
 };
 const config=freshConfig(),chat=createChatService({store,mode:'test',clock:()=>time}),media=createChatMediaService({store,storage,config,clock:()=>time});
 async function reserve(actor=a,count=1,key:string=crypto.randomUUID(),bookingId?:string){await chat.load(a);if(actor.uid===b.uid)await chat.load(b);return media.reserve(actor,key,{conversationId:actor.admin?a.uid:actor.uid,files:Array.from({length:count},()=>({bytes:100,type:'image/jpeg'})),...(bookingId?{bookingId}:{})});}
 function receipt(id:string,changes:any={}){const row=get(M.media,id),make=(name:string,width:number,height:number)=>{const data=Buffer.from('sanitized JPEG '+id+' '+name),path=`chat/${row.ownerUid}/${id}/${name}.jpg`,sha256=crypto.createHash('sha256').update(data).digest('hex'),generation=canonicalHash({ordinal:nextGeneration++});objects.set(path,{data,generation,mime:'image/jpeg',sha256});return{path,generation,bytes:data.length,width,height,sha256,mime:'image/jpeg'};};const claims={v:1,purpose:'receipt',projectId:config.projectId,bucket:config.bucket,mediaId:id,ownerUid:row.ownerUid,conversationId:row.conversationId,uploaderUid:row.uploaderUid,nonce:row.nonce,iat:time,exp:time+300000,sourceBytes:100,sourceFormat:'jpeg',full:make('full',2000,1333),thumbnail:make('thumb',400,266),...changes};return signChatMediaToken(claims,'receipt',secret);}
 return{rows,objects,store,media,chat,config,storage,reserve,receipt,get,entries,time:()=>time,advance:(ms:number)=>time+=ms,seed:(c:string,id:string,value:any)=>rows.set(c+'/'+id,clone(value))};
}

test('media configuration is opt-in, separate TEST only, private bucket and explicit free Supabase storage',()=>{
 assert.equal(readChatMediaConfig({},null),null);
 for(const override of[{VERCEL_ENV:'production'},{KRAKEN_CHAT_MEDIA_BUCKET:'vivid-kite-477020-h6.firebasestorage.app'},{KRAKEN_CHAT_MEDIA_SUPABASE_URL:'http://abcdefghijklmnopqrst.supabase.co'},{KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://evil.example/upload'},{KRAKEN_CHAT_MEDIA_SECRET:'short'},{KRAKEN_CHAT_MEDIA_PROVIDER:'cloud-run'}])assert.throws(()=>readChatMediaConfig({...env,...override},{projectId:'kraken-chat-test',origin}));
 assert.throws(()=>readChatMediaConfig(env,{projectId:'vivid-kite-477020-h6',origin}));
 const f=fixture();assert.throws(()=>createChatMediaService({store:f.store,storage:f.storage,config:{...f.config}}),{code:'CHAT_MEDIA_CONFIGURATION_REQUIRED'});
});
test('tokens expire in five minutes, reject tampering and cannot cross upload/receipt/access purposes',()=>{
 const time=Date.now(),payload={v:1,purpose:'upload',iat:time,exp:time+300000},token=signChatMediaToken(payload,'upload',secret);
 assert.deepEqual(verifyChatMediaToken(token,'upload',secret,time),payload);
 for(const [value,purpose,clock] of[[token+'x','upload',time],[token,'receipt',time],[token,'upload',time+300001],[signChatMediaToken({...payload,exp:time+300001},'upload',secret),'upload',time]])assert.throws(()=>verifyChatMediaToken(value,purpose as any,secret,Number(clock)),{code:'CHAT_MEDIA_TOKEN_INVALID'});
});
test('atomic quotas include abandoned reservations, cap batches at eight and release cancelled leases',async()=>{
 const f=fixture();for(let i=0;i<6;i++)await f.reserve(a,8);await f.reserve(a,2);
 await assert.rejects(f.reserve(a),{code:'CHAT_MEDIA_MONTHLY_LIMIT',status:429});
 const first=f.entries(M.media)[0];await f.media.cancel(a,'cancel-first-photo',first.id);assert.equal((await f.reserve(a)).length,1);
 await assert.rejects(f.reserve(a,9),{code:'CHAT_MEDIA_LIMIT'});
 f.advance(900001);assert.equal((await f.reserve(a,8)).length,8);
 assert.equal(f.objects.size,0);
});
test('same reserve key returns same IDs without duplicate quota, rejects changed selection, checks original size',async()=>{
 const f=fixture(),one=await f.reserve(a,2,'same-reserve-key'),two=await f.reserve(a,2,'same-reserve-key');assert.deepEqual(one.map(x=>x.id),two.map(x=>x.id));assert.equal(f.entries(M.media).length,2);
 await assert.rejects(f.reserve(a,1,'same-reserve-key'),{code:'IDEMPOTENCY_MISMATCH'});
 await assert.rejects(f.media.reserve(a,'too-large-original',{conversationId:a.uid,files:[{bytes:CHAT_MEDIA_MAX_BYTES+1,type:'image/jpeg'}]}),{code:'CHAT_MEDIA_FILE_INVALID'});
});
test('two concurrent reserve requests cannot push a customer over fifty photos in one month',async()=>{
 const f=fixture();for(let i=0;i<6;i++)await f.reserve(a,8);
 const result=await Promise.allSettled([f.reserve(a,2),f.reserve(a,2)]);assert.equal(result.filter(row=>row.status==='fulfilled').length,1);assert.equal(f.entries(M.media).length,50);assert.equal((result.find(row=>row.status==='rejected') as PromiseRejectedResult).reason.code,'CHAT_MEDIA_MONTHLY_LIMIT');
});
test('signed ingest receipts are bound to owner, nonce, prefix, actual generation, metadata and dimensions',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);
 await assert.rejects(f.media.finalize(b,'other-client-finalize',reservation.id,{receipt}),{code:'NOT_FOUND'});
 await assert.rejects(f.media.finalize(a,'forged-receipt-key',reservation.id,{receipt:reservation.ticket}),{code:'CHAT_MEDIA_TOKEN_INVALID'});
 for(const change of[{nonce:'forged-nonce'},{bucket:'vivid-kite-477020-h6.firebasestorage.app'},{sourceBytes:CHAT_MEDIA_MAX_BYTES+1},{sourceFormat:'svg'}])await assert.rejects(f.media.finalize(a,crypto.randomUUID(),reservation.id,{receipt:f.receipt(reservation.id,change)}),{code:'CHAT_MEDIA_RECEIPT_INVALID'});
 const finalReceipt=f.receipt(reservation.id),claims=verifyChatMediaToken(finalReceipt,'receipt',secret,f.time());claims.full.width=2001;
 await assert.rejects(f.media.finalize(a,'oversize-dimension',reservation.id,{receipt:signChatMediaToken(claims,'receipt',secret)}),{code:'CHAT_MEDIA_RECEIPT_INVALID'});
 claims.full.width=2000;claims.full.generation='9'.repeat(64);await assert.rejects(f.media.finalize(a,'forged-generation',reservation.id,{receipt:signChatMediaToken(claims,'receipt',secret)}),{code:'CHAT_MEDIA_OBJECT_INVALID'});
 claims.full.path='chat/client-b/'+reservation.id+'/full.jpg';await assert.rejects(f.media.finalize(a,'foreign-object-path',reservation.id,{receipt:signChatMediaToken(claims,'receipt',secret)}),{code:'CHAT_MEDIA_RECEIPT_INVALID'});
});
test('finalize retries consume quota once and photo-only send attaches once in the message transaction',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);
 const ref=await f.media.finalize(a,'finalize-stable-key',reservation.id,{receipt});assert.deepEqual(await f.media.finalize(a,'finalize-stable-key',reservation.id,{receipt}),ref);
 assert.equal(f.entries(M.quota)[0].used,1);
 const input={conversationId:a.uid,text:'',locale:'de',photoIds:[ref.id]};const sent=await f.chat.send(a,'send-photo-once-key',input);assert.deepEqual(sent.photos,[ref]);assert.equal(sent.text,'');assert.deepEqual(await f.chat.send(a,'send-photo-once-key',input),sent);
 assert.equal(f.get(M.media,ref.id).state,'attached');assert.equal(validChatMessage(sent),true);
 await assert.rejects(f.chat.send(a,'reuse-attached-photo',input),{code:'NOT_FOUND'});
 await assert.rejects(f.chat.send(a,'duplicate-photo-id',{...input,photoIds:[ref.id,ref.id]}),{code:'CHAT_MEDIA_LIMIT'});
 f.advance(360000);assert.deepEqual(await f.media.finalize(a,'finalize-stable-key',reservation.id,{receipt}),ref);
});
test('receipt from a cancelled upload cannot finalize, attach or mint download; originals never touch storage adapter',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.cancel(a,'cancel-upload-key',reservation.id);
 assert.equal(f.objects.size,0);await assert.rejects(f.media.finalize(a,'late-finalize-key',reservation.id,{receipt}),{code:'NOT_FOUND'});
 await assert.rejects(f.chat.send(a,'send-deleted-photo',{conversationId:a.uid,text:'',photoIds:[reservation.id]}),{code:'NOT_FOUND'});
 await assert.rejects(f.media.access(a,reservation.id),{code:'NOT_FOUND'});
});
test('private downloads use short same-origin capabilities, reject another client and die immediately on deletion',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.finalize(a,'finalize-download-key',reservation.id,{receipt});
 await assert.rejects(f.media.access(b,reservation.id),{code:'NOT_FOUND'});const access=await f.media.access(a,reservation.id),url=new URL(access.src,origin);assert.equal(url.origin,origin);assert.equal((await f.media.content(reservation.id,url.searchParams.get('token'))).mime,'image/jpeg');
 assert.equal(JSON.stringify(f.entries(chatMessagesPath(a.uid))).includes('token='),false);
 await f.media.cancel(a,'delete-ready-photo',reservation.id);await assert.rejects(f.media.content(reservation.id,url.searchParams.get('token')),{code:'NOT_FOUND'});
});
test('admin saves an independent clean copy only to a home belonging to that customer',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.finalize(a,'finalize-property-key',reservation.id,{receipt});
 f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:false});f.seed('kraken_dashboard_properties','home-b',{id:'home-b',ownerId:b.uid,archived:false});
 await assert.rejects(f.media.saveProperty(a,'customer-save-key',reservation.id,{propertyId:'home-a'}),{code:'FORBIDDEN'});
 await assert.rejects(f.media.saveProperty(owner,'wrong-home-key',reservation.id,{propertyId:'home-b'}),{code:'NOT_FOUND'});
 const copy=await f.media.saveProperty(owner,'save-to-home-key',reservation.id,{propertyId:'home-a'});assert.notEqual(copy.id,reservation.id);assert.equal(f.objects.size,4);assert.deepEqual(await f.media.saveProperty(owner,'save-to-home-key',reservation.id,{propertyId:'home-a'}),copy);
 await f.media.cancel(a,'delete-chat-source',reservation.id);assert.equal(f.objects.size,2);assert.deepEqual(await f.media.saveProperty(owner,'save-to-home-key',reservation.id,{propertyId:'home-a'}),copy);const access=await f.media.access(a,copy.id);assert.ok((await f.media.content(copy.id,new URL(access.src,origin).searchParams.get('token'))).data.length>0);
 f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:true});await assert.rejects(f.media.content(copy.id,new URL(access.src,origin).searchParams.get('token')),{code:'NOT_FOUND'});
});
test('failed property copy never deletes the source photo and maintenance purges only its own partial prefix',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.finalize(a,'copy-failure-finalize',reservation.id,{receipt});f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:false});
 const original=f.storage.copy;f.storage.copy=async(source,path,generation)=>{if(path.endsWith('/thumb.jpg'))throw new Error('temporary-copy-error');return original(source,path,generation);};
 await assert.rejects(f.media.saveProperty(owner,'partial-property-copy',reservation.id,{propertyId:'home-a'}));assert.equal(f.objects.size,3);assert.ok(f.objects.has(`chat/${a.uid}/${reservation.id}/full.jpg`));
 await f.chat.send(a,'retain-source-after-copy',{conversationId:a.uid,text:'Photo',photoIds:[reservation.id]});f.advance(900001);await f.media.maintenance();assert.equal(f.get(M.media,reservation.id).state,'attached');assert.equal(f.objects.size,2);
});
test('a failed concurrent property copy cannot erase generations attached by its successful sibling',async()=>{
 const f=fixture(),[reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.finalize(a,'concurrent-copy-finalize',reservation.id,{receipt});f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:false});
 let allowFirst:()=>void,allowSecond:()=>void,fullCalls=0,thumbCalls=0;
 const firstGate=new Promise<void>(resolve=>allowFirst=resolve),secondGate=new Promise<void>(resolve=>allowSecond=resolve),original=f.storage.copy;
 f.storage.copy=async(source,path,generation)=>{
  if(path.endsWith('/full.jpg')){const ordinal=++fullCalls,result=await original(source,path,generation);if(ordinal===1)await firstGate;else{allowFirst!();await secondGate;}return result;}
  if(++thumbCalls===2)throw new Error('source-was-deleted');return original(source,path,generation);
 };
 const first=f.media.saveProperty(owner,'property-copy-first',reservation.id,{propertyId:'home-a'}),second=f.media.saveProperty(owner,'property-copy-second',reservation.id,{propertyId:'home-a'});
 const saved=await first;await f.media.cancel(a,'cancel-source-mid-copy',reservation.id);allowSecond!();await assert.rejects(second);assert.equal(f.objects.size,2);const access=await f.media.access(a,saved.id);assert.ok((await f.media.content(saved.id,new URL(access.src,origin).searchParams.get('token'))).data.length>0);
});
test('media references reject persistent signed URLs and invalid photo metadata',()=>{
 const ref={id:'a'.repeat(32),width:2000,height:1000};assert.equal(validChatPhotoReference(ref),true);
 for(const change of[{src:'https://private/token'},{width:2001},{height:0},{id:'../private'}])assert.equal(validChatPhotoReference({...ref,...change}),false);
});
test('unused drafts and partial sanitized uploads are purged; chat retention uses three calendar months',async()=>{
 const f=fixture(),[draft]=await f.reserve();f.receipt(draft.id);f.objects.delete(`chat/${a.uid}/${draft.id}/thumb.jpg`);f.advance(900001);
 assert.equal((await f.media.maintenance()).deleted,1);assert.equal(f.objects.size,0);assert.equal(f.get(M.media,draft.id).objectsDeleted,true);
 const [reservation]=await f.reserve(),receipt=f.receipt(reservation.id);await f.media.finalize(a,'retention-finalize-key',reservation.id,{receipt});await f.chat.send(a,'retention-photo-send',{conversationId:a.uid,text:'',photoIds:[reservation.id]});
 f.advance(100*86400000);await f.media.maintenance();assert.equal(f.get(M.media,reservation.id).state,'deleted');assert.equal(f.objects.size,0);
 assert.equal(new Date(chatPhotoRetentionDeadline(Date.parse('2026-11-30T12:00:00Z'))).toISOString(),'2027-02-28T12:00:00.000Z');
});
test('completed service extends retention, archived property copies are physically purged and reruns are safe',async()=>{
 const f=fixture();f.seed('kraken_bookings','booking-a',{bookingId:'booking-a',ownerUid:a.uid,mode:'test',status:'requested'});const [reservation]=await f.reserve(a,1,'booked-reservation','booking-a'),receipt=f.receipt(reservation.id);await f.media.finalize(a,'booked-finalize-key',reservation.id,{receipt});await f.chat.send(a,'booked-photo-send',{conversationId:a.uid,text:'',bookingId:'booking-a',photoIds:[reservation.id]});
 f.seed('kraken_bookings','booking-a',{bookingId:'booking-a',ownerUid:a.uid,mode:'test',status:'completed',dashboardExecution:{completedAt:f.time()+86400000*60}});f.advance(86400000*100);await f.media.maintenance();assert.equal(f.get(M.media,reservation.id).state,'attached');
 f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:false});const copy=await f.media.saveProperty(owner,'save-retention-home',reservation.id,{propertyId:'home-a'});assert.equal((await f.media.propertyPhotos(a,'home-a'))[0].id,copy.id);await assert.rejects(f.media.propertyPhotos(b,'home-a'),{code:'NOT_FOUND'});
 f.seed('kraken_dashboard_properties','home-a',{id:'home-a',ownerId:a.uid,archived:true});f.advance(600001);await f.media.maintenance();assert.equal(f.get(M.media,copy.id).state,'deleted');assert.equal(f.objects.size,2);await f.media.maintenance();assert.equal(f.objects.size,2);
});
test('media HTTP endpoints verify fresh accounts and CSRF; disabled config never enables upload',async()=>{
 const f=fixture();let checked=false;
 const handler=createChatMediaRoutes({getRuntime:async()=>({media:f.media,mode:'test',origin}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{checked=revoked;return{uid:a.uid,email:a.email,email_verified:true};}}),validCapture:()=>true});
 async function call(path:string,method='GET',headers:Record<string,string>={},body:any={}){let status=200,data:any;const req:any={path:'/api/kraken-dashboard/chat/media'+path,method,query:{},body,get:(name:string)=>headers[name],is:(type:string)=>headers['Content-Type']===type};const res:any={set(){return this;},status(value:number){status=value;return this;},json(value:any){data=value;return this;}};await handler(req,res,()=>{throw new Error('unexpected next');});return{status,data};}
 assert.equal((await call('/config')).status,401);assert.equal((await call('/config','GET',{Authorization:'Bearer '+'a'.repeat(30)})).data.data.enabled,true);assert.equal(checked,true);
 const response=await call('/reservations','POST',{Authorization:'Bearer '+'a'.repeat(30),'Content-Type':'application/json','Idempotency-Key':'valid-idempotency'},{conversationId:a.uid,files:[{bytes:100,type:'image/jpeg'}]});assert.equal(response.status,403);
});
test('browser sends only prepared JPEG to its own authenticated endpoint with capture cookie, progress and abort',async()=>{
 let sent:Blob|undefined,aborted=false,capture=false;const prepared=new Blob(['prepared JPEG'],{type:'image/jpeg'}),headers:Record<string,string>={};const xhr:any={upload:{},open(_method:string,url:string){assert.equal(url,'http://127.0.0.1:4140/api/kraken-dashboard/chat/media/upload');},setRequestHeader(name:string,value:string){headers[name]=value;},abort(){aborted=true;this.onabort?.();},send(body:Blob){sent=body;this.upload.onprogress?.({lengthComputable:true,loaded:5,total:10});}};
 const client=createChatClient({uid:a.uid,identity:()=>({uid:a.uid,getIdToken:async()=>'fresh-id-token'}),origin:'http://127.0.0.1:4140',app:{options:{projectId:'demo-kraken-chat-phase1'}} as any,xhrFactory:()=>xhr,preparePhoto:async(_file,options)=>{options?.onProgress?.(100);return prepared;},fetcher:async(url,options)=>{capture=true;assert.equal(String(url),'http://127.0.0.1:4140/api/booking/config');assert.equal(options?.credentials,'same-origin');assert.equal(options?.cache,'no-store');return{ok:true} as Response;}});
 const file={size:100,type:'image/heic'} as File,reservation={id:'a'.repeat(32),ticket:'signed-ticket',url:'http://127.0.0.1:4140/api/kraken-dashboard/chat/media/upload',expiresAt:Date.now()+300000},signal=new AbortController(),progress:number[]=[],phases:string[]=[];
 await assert.rejects(client.media!.upload(file,{...reservation,url:'https://evil.example/upload'}),{code:'INVALID_SERVER_DATA'});
 const result=client.media!.upload(file,reservation,{signal:signal.signal,onProgress:value=>progress.push(value),onPhase:value=>phases.push(value)});await new Promise(resolve=>setImmediate(resolve));assert.equal(sent,prepared);assert.equal(capture,true);assert.equal(xhr.withCredentials,true);assert.equal(headers.Authorization,'Bearer fresh-id-token');assert.equal(headers['X-Kraken-Upload-Ticket'],'signed-ticket');assert.equal(headers['Content-Type'],'image/jpeg');assert.deepEqual(phases,['preparing','uploading']);assert.deepEqual(progress,[0,10,55]);signal.abort();await assert.rejects(result,{code:'CHAT_MEDIA_CANCELLED'});assert.equal(aborted,true);
});
