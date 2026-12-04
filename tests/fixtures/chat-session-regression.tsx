/** Synthetic local React state/effect races. No Firebase, mail or customer data. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ChatProvider,useKrakenChat} from '../../components/account/chat/ChatProvider';
import type {ChatClient,ChatConversation,ChatMessage,ChatState} from '../../src/chat/types';
import type {DashboardData} from '../../src/dashboard/types';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw new Error('Local TEST only');
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(yes=>resolve=yes);return{promise,resolve};};
const uidA='chat-session-a',uidB='chat-session-b';
const conversation=(uid:string,sequence:number,unread=0):ChatConversation=>({id:uid,ownerUid:uid,name:'PRIVATE '+uid,locale:'de',lastText:'PRIVATE '+uid+' '+sequence,updatedAt:new Date(Date.UTC(2026,11,3,10,0,sequence)).toISOString(),lastSequence:sequence,customerReadSequence:sequence-2,adminReadSequence:sequence-2,unreadCustomer:unread,unreadAdmin:unread,needsReply:true,isTest:true});
const message=(uid:string,sequence:number):ChatMessage=>({id:'m_'+sequence,conversationId:uid,ownerUid:uid,author:'admin',text:'PRIVATE '+uid+' '+sequence,bookingId:null,sequence,channel:'Web',locale:'de',createdAt:'2026-12-03T10:00:00Z',isTest:true});
const rows=(uid:string,start:number,end:number)=>Array.from({length:end-start+1},(_,index)=>message(uid,index+start));
const state=(uid:string,start=1,end=1,more=false):ChatState=>({conversations:[conversation(uid,end)],messages:rows(uid,start,end),settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:true},hasMore:more,nextBefore:more?start:null});
const firstA=deferred<ChatState>(),pendingA=deferred<ChatMessage>(),readA=deferred<ChatConversation>();
const callbacksA:((value:any)=>void)[]=[],callbacksB:((value:any)=>void)[]=[];
let scenario=new URLSearchParams(location.search).get('scenario')||'session';
const clientA:ChatClient={load:async(_id,before)=>before?state(uidA,1,50):firstA.promise,send:async()=>pendingA.promise,read:async()=>readA.promise,preferences:async emailNotifications=>({emailNotifications}),settings:async input=>input,subscribe(_id,callback){callbacksA.push(callback);callback(scenario==='races'?{conversations:[conversation(uidA,60,1)],messages:rows(uidA,51,60)}:{conversations:[conversation(uidA,1)],messages:rows(uidA,1,1)});return()=>{};}};
const makeB=(version:string):ChatClient=>({load:async()=>({...state(uidB),messages:[{...message(uidB,1),text:'PRIVATE B '+version}]}),send:async()=>message(uidB,2),read:async()=>conversation(uidB,2),preferences:async emailNotifications=>({emailNotifications}),settings:async input=>input,subscribe(_id,callback){callbacksB.push(callback);callback({conversations:[conversation(uidB,1)],messages:[{...message(uidB,1),text:'PRIVATE B '+version}]});return()=>{};}});
const clientB=makeB('one'),clientB2=makeB('two');
const data=(uid:string):DashboardData=>({session:{uid,role:'customer',name:uid,email:uid+'@example.test',locale:'de'},customers:[],properties:[],bookings:[],messages:[],audit:[]});
function Probe(){const chat=useKrakenChat()!;return <><pre id="chat-probe">{JSON.stringify({uid:chat.data.session.uid,messages:chat.messages,conversations:chat.conversations,pending:chat.pending,trusted:chat.trusted,unread:chat.unread,hasMore:chat.hasMore})}</pre><button id="trust" onClick={()=>chat.setTrusted(true)}>Trust this synthetic device</button><button id="pending" onClick={()=>void chat.send('UNSENT PRIVATE A')}>Start pending A</button><button id="earlier" onClick={()=>void chat.earlier()}>Earlier</button><button id="read" onClick={()=>chat.read(60)}>Read sequence60</button></>;}
function App(){const[uid,setUid]=useState(uidA),[client,setClient]=useState<ChatClient>(clientA);Object.assign(window,{__chatSession:{switchToB:()=>{setUid(uidB);setClient(clientB);},swapClient:()=>setClient(clientB2),resolveOldA:()=>{firstA.resolve(state(uidA));pendingA.resolve(message(uidA,2));callbacksA.forEach(callback=>callback({conversations:[conversation(uidA,3)],messages:rows(uidA,1,3)}));},resolveInitialRace:()=>firstA.resolve(state(uidA,51,59,true)),emitLiveRace:()=>callbacksA.forEach(callback=>callback({conversations:[conversation(uidA,61,1)],messages:rows(uidA,12,61)})),resolveReadRace:()=>readA.resolve(conversation(uidA,60,0)),emitOldB:()=>callbacksB[0]?.({conversations:[conversation(uidB,9)],messages:[{...message(uidB,9),text:'PRIVATE B old client'}]})}});return <I18nProvider initialLanguage="de"><ChatProvider data={data(uid)} client={client}><Probe/></ChatProvider></I18nProvider>;}
createRoot(document.getElementById('root')!).render(<App/>);
