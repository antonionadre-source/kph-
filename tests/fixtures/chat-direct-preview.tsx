/** Local visual/integration fixture using real React components, never provider APIs. */
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import DashboardShell from '../../components/account/DashboardShell';
import {ChatProvider,useKrakenChat} from '../../components/account/chat/ChatProvider';
import type {ChatClient,ChatConversation,ChatMediaClient,ChatMessage,ChatSettings,ChatState} from '../../src/chat/types';
import type {Booking,DashboardData,Gateway,Locale,Property} from '../../src/dashboard/types';
import '../../src/styles/fonts.css';
import '../../components/account/customer-updates.css';

if(!['127.0.0.1','localhost'].includes(location.hostname))throw new Error('LOCAL_TEST_ONLY');
const parameters=new URLSearchParams(location.search),admin=parameters.get('view')!=='client',empty=parameters.has('empty');
const requested=parameters.get('lang')|| (admin?'es':'de'),language=(ACCOUNT_LOCALES.includes(requested as Locale)?requested:'de') as Locale;
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
const customerUid='direct-customer-test',ownerUid='direct-owner-test',bookingId='direct-booking-test';
const home:Property={id:'direct-home-test',ownerId:customerUid,name:'Vivienda TEST',type:'apartment',street:'Dirección TEST',number:'1',postalCode:'8200',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'',favoriteService:'moveout',archived:false,revision:1};
const booking:Booking={id:bookingId,reference:'K-TEST-DIRECT-001',customerId:customerUid,service:'moveout',propertySnapshot:home,scopeSnapshot:{extras:[],notes:''},price:{totalCents:null,currency:'CHF',pricingVersion:'TEST'},confirmedPrice:null,requestedStart:'2026-12-05T08:00:00Z',confirmedStart:'2026-12-05T08:00:00Z',proposedStart:null,status:'confirmed',paymentStatus:'not_requested',refundStatus:'none',paidCents:0,refundedCents:0,locale:'de',terms:{version:'TEST',acceptedAt:'2026-12-03T10:00:00Z'},createdAt:'2026-12-03T10:00:00Z',revision:1,isTest:true,requiresCustomerAcceptance:false};
const names=['Cliente TEST Uno','Cliente TEST Dos','Cliente TEST Tres','Cliente TEST Cuatro','Cliente TEST Cinco'];
const uidAt=(index:number)=>index===0?customerUid:customerUid+'-'+index;
const customer=(index:number)=>({id:uidAt(index),name:names[index],email:'client-'+index+'@example.test',phone:'',locale:'de' as Locale,isTest:true});
const data:DashboardData={session:{uid:admin?ownerUid:customerUid,role:admin?'admin':'customer',name:admin?'Propietario TEST':names[0],email:admin?'owner@example.test':'client-0@example.test',locale:language},customers:admin?names.map((_,index)=>customer(index)):[customer(0)],properties:[home],bookings:[booking],messages:[],audit:[],contactEnquiries:[],capabilities:{allowedCheckoutOrigins:[],messages:true,emailReplies:false,payments:false,refunds:false,invoices:false}};
const created=(sequence:number)=>new Date(Date.UTC(2026,11,3,9,sequence*2)).toISOString();
const makeMessage=(sequence:number,author:ChatMessage['author'],text:string):ChatMessage=>({id:'m_'+String(sequence).padStart(12,'0'),conversationId:customerUid,ownerUid:customerUid,author,text,bookingId:sequence%50===0?bookingId:null,createdAt:created(sequence),sequence,channel:sequence%31===0?'E-Mail':'Web',locale:'de',isTest:true});
let messages:ChatMessage[]=empty?[]:Array.from({length:200},(_,index)=>makeMessage(index+1,index%5<2?'customer':'admin',(language==='de'?'Nachricht TEST ':'Mensaje TEST ')+(index+1)));
let settings:ChatSettings={responseTime:'',quickReplies:['Bitte senden Sie uns Fotos der Wohnung.','Bitte prüfen Sie Ihre Zahlungsinformationen im Kundenbereich.','Wir kommen um …','Vielen Dank für Ihren Auftrag.']},preferences={emailNotifications:true};
let sequence=messages.length,sendCalls=0,readCalls=0;
// Bounded, visibly synthetic UI simulation. This does not emulate cloud security or sanitization.
let mediaSequence=0,mediaFailNext=false,mediaCancelFailNext=false,mediaHold=false,mediaAccessMs=300000;
const mediaEntries=new Map<string,{ready:boolean;attached:boolean}>(),mediaCopies=new Set<string>(),mediaStats={reserved:0,uploaded:0,cancelled:0,deleteAttempts:0,accessed:0,saved:0};
const media:ChatMediaClient={
 async config(){return{enabled:true,maxBytes:10*1024*1024,maxFiles:8,monthlyLimit:50};},
 async reserve(input){if(input.conversationId!==customerUid||input.files.length!==1)throw Error('LOCAL_MEDIA_SCOPE');const id='local-photo-'+(++mediaSequence);mediaEntries.set(id,{ready:false,attached:false});mediaStats.reserved++;return[{id,url:location.origin+'/__unused_simulated_upload',ticket:'SIMULATION_ONLY',expiresAt:Date.now()+300000}];},
 upload(_file,reservation,options={}){mediaStats.uploaded++;options.onPhase?.('preparing');return new Promise((resolve,reject)=>{let progress=0;const fail=mediaFailNext;mediaFailNext=false;const cancel=()=>{clearInterval(timer);options.signal?.removeEventListener('abort',cancel);reject(new DOMException('Cancelled','AbortError'));};const timer=setInterval(()=>{options.onPhase?.('uploading');if(options.signal?.aborted){cancel();return;}if(fail){clearInterval(timer);options.signal?.removeEventListener('abort',cancel);reject(Error('SIMULATED_FAILURE'));return;}progress=Math.min(100,progress+20);options.onProgress?.(progress);if(progress===100&&!mediaHold){clearInterval(timer);options.signal?.removeEventListener('abort',cancel);resolve('SIMULATED_RECEIPT:'+reservation.id);}},30);options.signal?.addEventListener('abort',cancel,{once:true});});},
 async finalize(id){const row=mediaEntries.get(id);if(!row)throw Error('LOCAL_MEDIA_NOT_FOUND');row.ready=true;return{id,width:2,height:2};},
 async cancel(id){mediaStats.deleteAttempts++;if(mediaCancelFailNext){mediaCancelFailNext=false;throw Error('SIMULATED_DELETE_FAILURE');}mediaStats.cancelled++;const deleted=mediaEntries.delete(id);return{deleted};},
 async access(id){const row=mediaEntries.get(id);if(!row?.ready)throw Error('LOCAL_MEDIA_NOT_FOUND');mediaStats.accessed++;const src=location.origin+'/tests/fixtures/chat-media-sample.svg?simulation='+mediaStats.accessed;return{id,width:2,height:2,src,thumbnail:src,expiresAt:Date.now()+mediaAccessMs};},
 async saveProperty(id,propertyId){if(!admin||propertyId!==home.id||!mediaEntries.get(id)?.attached)throw Error('LOCAL_MEDIA_FORBIDDEN');mediaStats.saved++;mediaCopies.add('copy-'+id);return{id:'copy-'+id,width:2,height:2};},
 async propertyPhotos(){return[];},
};
let earlierGate:Promise<void>|null=null,releaseEarlier:(()=>void)|null=null;
let conversations:ChatConversation[]=names.map((name,index)=>({id:uidAt(index),ownerUid:uidAt(index),name,locale:'de',lastText:index===0?messages.at(-1)?.text||'':'Conversación TEST',updatedAt:index===0?messages.at(-1)?.createdAt||new Date().toISOString():'2026-12-03T08:00:00Z',lastSequence:index===0?sequence:0,customerReadSequence:index===0?Math.max(0,sequence-1):0,adminReadSequence:index===0?Math.max(0,sequence-2):0,unreadCustomer:index===0&&!admin&&sequence?1:0,unreadAdmin:index===0&&admin&&sequence?2:0,needsReply:index===0,isTest:true,...(index===0&&sequence?{lastAuthor:messages.at(-1)!.author}:{})}));
const subscriptions=new Map<number,{id:string|null;callback:(value:any)=>void}>();let nextSubscription=0;
function visibleConversations(){return admin?conversations:conversations.filter(row=>row.id===customerUid);}
function notify(){for(const sub of subscriptions.values()){const selected=sub.id?conversations.find(row=>row.id===sub.id):null;sub.callback(sub.id?{conversations:selected?[structuredClone(selected)]:[],messages:messages.filter(message=>message.conversationId===sub.id).slice(-30).map(row=>structuredClone(row))}:{conversations:structuredClone(visibleConversations())});}}
function append(text:string,author:ChatMessage['author'],input?:Parameters<ChatClient['send']>[0]){
 if(messages.length>=400)throw new Error('FIXTURE_LIMIT');
 const message={...makeMessage(++sequence,author,text),bookingId:input?.bookingId||null,createdAt:new Date().toISOString()};
 if(input?.photoIds?.length){message.photos=input.photoIds.map(id=>{const row=mediaEntries.get(id);if(!row?.ready)throw Error('LOCAL_MEDIA_NOT_READY');row.attached=true;return{id,width:2,height:2};});}
 const quoted=input?.replyToMessageId&&messages.find(row=>row.id===input.replyToMessageId);if(quoted)message.replyTo={id:quoted.id,text:quoted.text.slice(0,240),author:quoted.author,channel:quoted.channel};
 messages.push(message);conversations=conversations.map(row=>row.id===customerUid?{...row,lastText:message.text,lastSequence:message.sequence,lastAuthor:message.author,updatedAt:message.createdAt,unreadAdmin:row.unreadAdmin+(author==='customer'?1:0),unreadCustomer:row.unreadCustomer+(author==='admin'?1:0),needsReply:author==='customer'}:row);notify();return structuredClone(message);
}
const client:ChatClient={
 async load(id,before){const selected=id||(!admin?customerUid:null);if(!admin&&selected!==customerUid)throw new Error('FIXTURE_FORBIDDEN');const history=selected?messages.filter(row=>row.conversationId===selected&&(!before||row.sequence<before)):[],page=history.slice(-30),result={conversations:structuredClone(visibleConversations()),messages:structuredClone(page),settings:structuredClone(settings),preferences:{...preferences},hasMore:history.length>30,nextBefore:history.length>30?page[0].sequence:null} satisfies ChatState;if(before&&earlierGate)await earlierGate;return result;},
 ...(parameters.get('media')==='simulation'?{media}:{}),
 async send(input){if(input.conversationId!==customerUid||(!input.text.trim()&&!input.photoIds?.length)||input.text.length>2000||sendCalls>=20)throw new Error('FIXTURE_SEND_REJECTED');sendCalls++;return append(input.text,admin?'admin':'customer',input);},
 async read(id,at){if(!admin&&id!==customerUid)throw new Error('FIXTURE_FORBIDDEN');readCalls++;conversations=conversations.map(row=>row.id===id?{...row,...(admin?{adminReadSequence:Math.max(row.adminReadSequence,at),adminReadAt:new Date().toISOString(),unreadAdmin:0}:{customerReadSequence:Math.max(row.customerReadSequence,at),customerReadAt:new Date().toISOString(),unreadCustomer:0})}:row);notify();return structuredClone(conversations.find(row=>row.id===id)!);},
 async preferences(enabled){preferences={emailNotifications:enabled};return{...preferences};},
 async settings(input){settings=structuredClone(input);return structuredClone(settings);},
 subscribe(id,callback){const key=++nextSubscription;subscriptions.set(key,{id,callback});queueMicrotask(()=>{if(subscriptions.has(key))notify();});return()=>{subscriptions.delete(key);};},
};
const unavailable=async()=>{throw new Error('LOCAL_CHAT_FIXTURE_ONLY');};
const gateway:Gateway={mode:'demo',load:async()=>data,saveProperty:unavailable,archiveProperty:unavailable,quote:unavailable,requestBooking:unavailable,checkout:unavailable,acceptProposal:unavailable,sendMessage:unavailable,updateProfile:unavailable,adminAction:unavailable,signOut:unavailable};
function FixtureControl(){const chat=useKrakenChat()!,initial=useRef(false);useEffect(()=>{if(!chat.ready||initial.current)return;initial.current=true;chat.open(customerUid);},[chat.ready]);Object.assign(window,{__chatDirectPreview:{testOnly:true,trust:(value:boolean)=>chat.setTrusted(value),mediaSnapshot:()=>({...mediaStats,savedCopies:mediaCopies.size,entries:mediaEntries.size,attached:[...mediaEntries.values()].filter(row=>row.attached).length}),mediaHold:(value:boolean)=>{mediaHold=value;},mediaFailNext:()=>{mediaFailNext=true;},mediaDeleteFailNext:()=>{mediaCancelFailNext=true;},emitSharedPhoto:(author:'admin'|'customer')=>{const id='local-photo-'+(++mediaSequence);mediaEntries.set(id,{ready:true,attached:false});append('',author,{conversationId:customerUid,text:'',locale:language,photoIds:[id]});},mediaAccessMs:(value:number)=>{mediaAccessMs=value;},unmount:()=>fixtureRoot.unmount(),total:()=>messages.length,sendCalls:()=>sendCalls,readCalls:()=>readCalls,emitIncoming:()=>append('Mensaje nuevo TEST',admin?'customer':'admin'),pauseEarlier:()=>{earlierGate=new Promise(resolve=>{releaseEarlier=resolve;});},resumeEarlier:()=>{releaseEarlier?.();earlierGate=null;releaseEarlier=null;},open:()=>chat.open(customerUid),snapshot:()=>({selected:chat.selected,ready:chat.ready,count:chat.messages.length,hasMore:chat.hasMore,opened:chat.opened,pending:chat.pending.length,error:chat.error})}});return <span id="chat-direct-fixture" hidden data-ready={chat.ready} data-role={admin?'owner':'client'}/>;}
function App(){const[tab,setTab]=useState(admin?'messages':'bookings');return <I18nProvider initialLanguage={language}><div className="kr-account" lang={language}><ChatProvider data={data} client={client} admin={admin}><FixtureControl/><DashboardShell data={data} gateway={gateway} tab={tab} admin={admin} onNavigate={value=>{setTab(new URL(value,location.origin).searchParams.get('tab')||(value.includes('admin')?'today':'home'));}} onSignOut={unavailable} refresh={async()=>{}} notify={()=>{}}/></ChatProvider></div></I18nProvider>;}
// A fixture link must never leave this bounded local harness for another app route.
document.addEventListener('click',event=>{const anchor=(event.target as Element).closest?.('a[href]');if(anchor)event.preventDefault();},true);
const fixtureRoot=createRoot(document.getElementById('root')!);fixtureRoot.render(<App/>);
