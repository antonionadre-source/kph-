import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {app,auth,chatTestBrowserConfig,chatProductionBrowserConfig} from '../../../src/auth/firebase-client';
import {matchingChatCapability} from '../../../src/chat/production-config';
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
/** Both build and server must identify the same project, database and environment. */
export function ConnectedChatTestBoundary({data,admin,search,children}:{data:DashboardData;admin:boolean;search:string;children:ReactNode}){
  const config=chatTestBrowserConfig||chatProductionBrowserConfig,{language}=useTranslation(),uid=data.session.uid;
  const[ready,setReady]=useState(''),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!config)return;
    let active=true;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);setReady('');setError(false);
    void(async()=>{
      const person=auth.currentUser;if(!person||person.uid!==uid)throw new Error('SESSION_CHANGED');
      const token=await person.getIdToken();if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
      const response=await fetch('/api/kraken-dashboard/chat/config',{headers:{Authorization:'Bearer '+token},credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      const result=await response.json();if(!response.ok||!matchingChatCapability(config,result?.data)||auth.currentUser?.uid!==uid)throw new Error('CHAT_TEST_NOT_READY');
      if(active)setReady(uid);
    })().catch(()=>{if(active)setError(true);}).finally(()=>clearTimeout(timeout));
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[uid,retry]);
  const client=useMemo(()=>{if(!config)return null;try{return createChatClient({uid,identity:()=>auth.currentUser,origin:config.origin,app,databaseId:config.databaseId,...(config.environment==='connected-test'?{connectedTest:config}:{connectedProduction:config})});}catch{return null;}},[uid]);
  if(!config)return <>{children}</>;
  if(!client)return <>{children}</>;
  return <><ChatProvider data={data} client={client} admin={admin} enabled={ready===uid}>{children}{ready===uid&&<OpenLinkedChat search={search}/>}</ChatProvider>{error&&<section role="status" className="card kr-chat-connection-state"><p>{chatText(language,'unavailable')}</p><button type="button" className="button" onClick={()=>setRetry(value=>value+1)}>{chatText(language,'retry')}</button></section>}</>;
}
