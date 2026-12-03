import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {app,auth,chatTestBrowserConfig} from '../../../src/auth/firebase-client';
import {matchingChatTestCapability} from '../../../src/chat/test-config';
import {createChatClient} from '../../../src/chat/client';
import {chatText} from '../../../src/chat/copy';
import type {DashboardData} from '../../../src/dashboard/types';
import {useTranslation} from '../../../i18n';
import {ChatProvider,useKrakenChat} from './ChatProvider';

function OpenLinkedChat({search}:{search:string}){
  const chat=useKrakenChat();
  useEffect(()=>{if(chat&&!chat.admin&&new URLSearchParams(search).get('chat')==='1')chat.open();},[search]);
  return null;
}
/** Both build and server must identify the same isolated TEST environment. */
export function ConnectedChatTestBoundary({data,admin,search,children}:{data:DashboardData;admin:boolean;search:string;children:ReactNode}){
  const config=chatTestBrowserConfig,{language}=useTranslation(),uid=data.session.uid;
  const[ready,setReady]=useState(''),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!config)return;
    let active=true;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);setReady('');setError(false);
    void(async()=>{
      const person=auth.currentUser;if(!person||person.uid!==uid)throw new Error('SESSION_CHANGED');
      const token=await person.getIdToken();if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
      const response=await fetch('/api/kraken-dashboard/chat/config',{headers:{Authorization:'Bearer '+token},credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      const result=await response.json();if(!response.ok||!matchingChatTestCapability(config,result?.data)||auth.currentUser?.uid!==uid)throw new Error('CHAT_TEST_NOT_READY');
      if(active)setReady(uid);
    })().catch(()=>{if(active)setError(true);}).finally(()=>clearTimeout(timeout));
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[uid,retry]);
  const client=useMemo(()=>config&&ready===uid?createChatClient({uid,identity:()=>auth.currentUser,origin:config.origin,app,databaseId:config.databaseId,connectedTest:config}):null,[uid,ready]);
  if(!config)return <>{children}</>;
  if(!client)return <section role={error?'alert':'status'} className="card kr-chat-test-gate"><p>{chatText(language,error?'unavailable':'loading')}</p>{error&&<button type="button" className="button" onClick={()=>setRetry(value=>value+1)}>{chatText(language,'retry')}</button>}</section>;
  return <ChatProvider data={data} client={client} admin={admin}>{children}<OpenLinkedChat search={search}/></ChatProvider>;
}
