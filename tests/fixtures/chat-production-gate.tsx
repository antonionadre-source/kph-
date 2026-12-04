/** Synthetic local lifecycle proof; no Firebase, account or provider requests. */
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ChatProvider,useKrakenChat} from '../../components/account/chat/ChatProvider';
import type {ChatClient} from '../../src/chat/types';
import type {DashboardData} from '../../src/dashboard/types';
if(!['localhost','127.0.0.1'].includes(location.hostname))throw new Error('Local fixture required');
const calls={loads:0,listeners:0,unsubscribes:0,media:0,mounts:0};
const client:ChatClient={isTest:false,load:async()=>{calls.loads++;return{conversations:[],messages:[],settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:true},hasMore:false,nextBefore:null};},send:async()=>{throw new Error('No sends in fixture');},read:async()=>{throw new Error('No reads in fixture');},preferences:async enabled=>({emailNotifications:enabled}),settings:async input=>input,subscribe(){calls.listeners++;return()=>{calls.unsubscribes++;};},media:{config:async()=>{calls.media++;return{enabled:false,maxBytes:10485760,maxFiles:8,monthlyLimit:50};}} as any};
const data:DashboardData={session:{uid:'synthetic-production-owner',role:'admin',name:'Synthetic owner',email:'synthetic@example.test',locale:'es'},customers:[],properties:[],bookings:[],messages:[],audit:[]};
function Dashboard(){const[draft,setDraft]=useState(''),chat=useKrakenChat();useEffect(()=>{calls.mounts++;},[]);return <main><h1>Dashboard remains available</h1><label>Draft<input id="draft" value={draft} onChange={event=>setDraft(event.target.value)}/></label><output id="chat-status">{chat?'active':'inactive'}</output></main>;}
function App(){const[enabled,setEnabled]=useState(false);Object.assign(window,{__productionChatGate:{calls,enable:()=>setEnabled(true),disable:()=>setEnabled(false)}});return <I18nProvider initialLanguage="es"><ChatProvider client={client} data={data} admin enabled={enabled}><Dashboard/></ChatProvider></I18nProvider>;}
createRoot(document.getElementById('root')!).render(<App/>);
