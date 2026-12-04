import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {initializeApp} from 'firebase/app';
import {I18nProvider} from '../../i18n';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import DashboardShell from '../../components/account/DashboardShell';
import {ChatProvider} from '../../components/account/chat/ChatProvider';
import {createChatClient} from '../../src/chat/client';
import type {DashboardData,Gateway,Locale} from '../../src/dashboard/types';
import '../../components/account/customer-updates.css';

const parameters=new URLSearchParams(location.search),identityId=parameters.get('identity')||'chat-client-a',language=(parameters.get('lang')||'de') as Locale;
if(!['127.0.0.1','localhost'].includes(location.hostname))throw new Error('Local TEST only');
const fixture=await fetch('/__test/fixture?identity='+encodeURIComponent(identityId)+'&lang='+language).then(async response=>{if(!response.ok)throw new Error('TEST fixture unavailable');return response.json();});
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
const app=initializeApp({projectId:'demo-kraken-chat-phase1',apiKey:'demo-local-only'},'chat-test-'+identityId);
const identity={uid:identityId,getIdToken:async()=>fixture.token};
const client=createChatClient({uid:identityId,identity:()=>identity,origin:location.origin,app,emulatorHost:'127.0.0.1:8189',mockUserToken:fixture.claims});
const unavailable=async()=>{throw new Error('This local TEST is restricted to chat.');};
function TestApp(){
  const data=fixture.data as DashboardData,admin=data.session.role==='admin';
  const[tab,setTab]=useState(parameters.get('tab')||(admin?'messages':'bookings'));
  const gateway=useMemo(()=>({mode:'demo',load:async()=>data,saveProperty:unavailable,archiveProperty:unavailable,quote:unavailable,requestBooking:unavailable,checkout:unavailable,acceptProposal:unavailable,sendMessage:unavailable,updateProfile:unavailable,adminAction:unavailable,signOut:async()=>{location.href='/__kraken_chat_test';}} as Gateway),[data]);
  return <I18nProvider initialLanguage={language}><div style={{background:'#a1f3cc',color:'#002c49',padding:'10px 16px',fontFamily:'sans-serif',fontSize:14,position:'relative',zIndex:20}}><strong>TEST LOCAL · Sin clientes ni correos reales</strong><span style={{display:'flex',gap:16,flexWrap:'wrap',marginTop:6}}>{['chat-client-a','chat-client-b','chat-owner'].map(id=><a key={id} href={'/__kraken_chat_test?identity='+id+'&lang='+language}>{id===identityId?<strong>{id}</strong>:id}</a>)}<a href="/__test/mail" target="_blank" rel="noreferrer">Buzón TEST</a></span></div><div className="kr-account" lang={language}><ChatProvider data={data} client={client} admin={admin}><DashboardShell data={data} gateway={gateway} tab={tab} admin={admin} onNavigate={path=>setTab(new URL(path,location.origin).searchParams.get('tab')||(path.includes('admin')?'today':'home'))} onSignOut={unavailable} refresh={async()=>{}} notify={()=>{}}/></ChatProvider></div></I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<TestApp/>);
