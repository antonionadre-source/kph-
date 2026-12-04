/** Local integration fixture. This file is never imported by server.ts or a deployment. */
import express from 'express';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Firestore} from 'firebase-admin/firestore';
import {createServer as createViteServer} from 'vite';
import {createChatStore} from '../server/chat-store.ts';
import {createChatService} from '../server/chat-service.ts';
import {createChatHandler} from '../server/chat-handler.ts';
import {createChatEmailStore} from '../server/chat-email-store.ts';
import {createChatEmailService,createChatTestEmailSink} from '../server/chat-email.ts';
import type {DashboardData,Locale} from '../src/dashboard/types';

const origin='http://127.0.0.1:4339',projectId='demo-kraken-chat-phase1';
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8189'||process.env.VERCEL)throw new Error('Start the local Firestore TEST emulator on 127.0.0.1:8189 first.');
// No ADC, real mail, payments or external recipients are consumed by this fixture.
const app=express(),db=new Firestore({projectId,host:process.env.FIRESTORE_EMULATOR_HOST,ssl:false,credentials:{client_email:'demo@example.test',private_key:'unused-emulator-only'}});
const now=Date.now();let clockOffset=0;const clock=()=>Date.now()+clockOffset,chat=createChatService({store:createChatStore(db),mode:'test',clock});
const identities=Object.fromEntries([
  ['chat-client-a','Anna TEST','anna@example.test',false],['chat-client-b','Bruno TEST','bruno@example.test',false],['chat-owner','Kraken TEST','owner@example.test',true],
].map(([uid,name,email,admin])=>[uid,{uid,name,email,email_verified:true,admin,locale:'de'}])) as Record<string,any>;
const token=(uid:string)=>Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify({...identities[uid],sub:uid,aud:projectId,iss:`https://securetoken.google.com/${projectId}`,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+86400})).toString('base64url')+'.test';
const tokens=new Map(Object.keys(identities).map(uid=>[token(uid),identities[uid]]));
const auth={async verifyIdToken(value:string,revoked:boolean){if(revoked!==true||!tokens.has(value))throw Object.assign(new Error('TEST session required'),{code:'auth/invalid-id-token'});return tokens.get(value);}};
const property=(uid:string)=>({id:'home-'+uid,ownerId:uid,name:'TEST Wohnung',type:'apartment' as const,street:'Testweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Synthetic TEST home',favoriteService:'regular' as const,archived:false,revision:1});
const booking=(uid:string)=>({id:'booking-'+uid,reference:uid==='chat-client-a'?'K-TEST-ANNA':'K-TEST-BRUNO',customerId:uid,service:'regular' as const,propertySnapshot:property(uid),scopeSnapshot:{extras:[],notes:''},price:{totalCents:10000,currency:'CHF' as const,pricingVersion:'test'},confirmedPrice:null,requestedStart:new Date(now+86400000).toISOString(),confirmedStart:null,proposedStart:null,status:'requested' as const,paymentStatus:'not_requested' as const,refundStatus:'none' as const,paidCents:0,refundedCents:0,locale:'de' as const,terms:{version:'TEST',acceptedAt:new Date(now).toISOString()},createdAt:new Date(now).toISOString(),revision:1,isTest:true,requiresCustomerAcceptance:false});
for(const uid of ['chat-client-a','chat-client-b']){
  await db.collection('kraken_bookings').doc('booking-'+uid).set({bookingId:'booking-'+uid,ownerUid:uid,mode:'test',isTest:true,language:'de'});
  await db.collection('kraken_dashboard_messages').doc('legacy-'+uid).set({id:'legacy-'+uid,bookingId:'booking-'+uid,ownerUid:uid,author:'customer',text:'Historische TEST-Nachricht zum Auftrag.',createdAt:new Date(now-3600000).toISOString(),locale:'de',delivery:'sent'});
  const person=identities[uid];await chat.load({uid,email:person.email,name:person.name,verified:true,admin:false,locale:'de'});
}
const sink=createChatTestEmailSink(Object.values(identities).map(identity=>identity.email));
const webhookSecret='whsec_'+Buffer.from('local-chat-svix-secret-not-a-credential').toString('base64'),received=new Map<string,any>();
const mail=createChatEmailService({store:createChatEmailStore(db),sink,ownerEmail:'owner@example.test',origin,replyDomain:'reply.kraken.test',replySecret:'local-chat-reply-secret-only-for-test-fixtures',webhookSecret,clock,
  identity:async uid=>{const identity=identities[uid];if(!identity)throw new Error('Unknown TEST identity');return{uid,email:identity.email,emailVerified:true,disabled:false,name:identity.name};},
  fetchReceived:async id=>{if(!received.has(id))throw new Error('Unknown TEST email');return received.get(id);},verifyInboundSender:async email=>email.headers?.['x-test-sender-auth']==='fixture-verified',appendInbound:chat.send,
});
app.use((_req,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});next();});
app.use(express.json({limit:'16kb'}));
const capture=crypto.randomUUID();
app.get('/api/booking/config',(_req,res)=>res.cookie('kraken_chat_test_capture',capture,{httpOnly:true,sameSite:'strict',path:'/'}).json({test:true}));
app.use(createChatHandler({getRuntime:async()=>({chat,origin,mode:'test'}),getAuth:async()=>auth,validCapture:req=>(req.get('Cookie')||'').split(';').some(cookie=>cookie.trim()==='kraken_chat_test_capture='+capture),clock}));
app.get('/__test/fixture',(req,res)=>{
  const uid=String(req.query.identity||'chat-client-a'),person=identities[uid];if(!person)return res.status(404).end();
  const locale=(['de','en','es','pt','it','fr'].includes(String(req.query.lang))?String(req.query.lang):'de') as Locale,customers=Object.values(identities).filter(identity=>!identity.admin&& (person.admin||identity.uid===uid));
  const data:DashboardData={session:{uid,role:person.admin?'admin':'customer',name:person.name,email:person.email,locale},customers:customers.map(identity=>({id:identity.uid,name:identity.name,email:identity.email,phone:'',locale,isTest:true})),properties:customers.map(identity=>property(identity.uid)),bookings:customers.map(identity=>booking(identity.uid)),messages:[],audit:[],contactEnquiries:[],capabilities:{allowedCheckoutOrigins:[],messages:true,emailReplies:false,invoices:false}};
  return res.json({data,claims:{sub:uid,email:person.email,email_verified:true,admin:person.admin},token:[...tokens].find(([,identity])=>identity.uid===uid)![0]});
});
app.get('/__test/mail',(_req,res)=>res.json({test:true,now:new Date(clock()).toISOString(),messages:sink.messages}));
app.post('/__test/advance',async(req,res)=>{const milliseconds=req.body?.milliseconds;if(!Number.isSafeInteger(milliseconds)||milliseconds<0||milliseconds>86400000)return res.status(400).end();clockOffset+=milliseconds;await mail.runDue();return res.json({test:true,now:clock(),messages:sink.messages});});
app.post('/__test/reply',async(req,res)=>{
  const previous=sink.messages.find(message=>message.id===req.body?.mailId),identity=Object.values(identities).find(identity=>identity.email===previous?.to);
  if(!previous?.replyTo||!identity||typeof req.body?.text!=='string')return res.status(400).json({test:true,error:'A TEST mail with Reply-To is required.'});
  const id=crypto.randomUUID();received.set(id,{id,from:identity.email,to:[previous.replyTo],text:req.body.text,message_id:'test-'+id,headers:{'x-test-sender-auth':'fixture-verified'}});
  const raw=Buffer.from(JSON.stringify({type:'email.received',created_at:new Date().toISOString(),data:{email_id:id,from:identity.email,to:[previous.replyTo]}})),timestamp=String(Math.floor(Date.now()/1000)),event='test-'+id;
  const signature=crypto.createHmac('sha256',Buffer.from(webhookSecret.slice(6),'base64')).update(event+'.'+timestamp+'.'+raw).digest('base64');
  try{return res.json({test:true,result:await mail.receive(raw,{'svix-id':event,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature})});}catch(error:any){return res.status(error.status||500).json({error:{code:error.code||'TEST_REPLY_FAILED'}});}
});
app.use('/api',(_req,res)=>res.status(404).json({error:{code:'TEST_CHAT_ONLY'}}));
const vite=await createViteServer({configFile:false,server:{middlewareMode:true,hmr:false},appType:'custom',plugins:[],root:process.cwd()});
app.get('/__kraken_chat_test',async(req,res)=>res.type('html').send(await vite.transformIndexHtml(req.originalUrl,'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kraken · Chat TEST local</title></head><body style="margin:0"><div id="root"></div><script type="module" src="/tests/fixtures/chat-test-app.tsx"></script></body></html>')));
app.get('/__chat_session_regression',async(req,res)=>res.type('html').send(await vite.transformIndexHtml(req.originalUrl,await readFile(new URL('../tests/fixtures/chat-session-regression.html',import.meta.url),'utf8'))));
app.use(vite.middlewares);
const server=app.listen(4339,'127.0.0.1',()=>console.log('Kraken chat TEST: '+origin+'/__kraken_chat_test'));
// Local only: a durable outbox is checked every second. The production daily cron
// is deliberately unchanged; no external transport is reachable from this worker.
const worker=setInterval(()=>{void mail.runDue().catch(()=>console.warn('[chat:test-worker]',{code:'TEST_MAIL_PENDING'}));},1000);worker.unref();
process.on('SIGTERM',()=>{clearInterval(worker);server.close();void vite.close();void db.terminate();});
