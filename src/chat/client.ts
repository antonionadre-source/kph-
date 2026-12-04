import type {ChatClient,ChatIdentity,ChatState,ChatMessage,ChatConversation,ChatSettings} from './types';
import type {FirebaseApp} from 'firebase/app';
import type {EmulatorMockTokenOptions} from 'firebase/firestore';
import {chatCloudTestOrigin,isChatCloudTestProjectId,type ChatCloudTestBrowserConfig} from './test-config';

export class ChatClientError extends Error {constructor(public code:string,public status=503){super(code);}}
export function chatTestEnabled(){return (import.meta as any).env?.VITE_KRAKEN_CHAT_ENABLED==='true'&&typeof window!=='undefined'&&['localhost','127.0.0.1','[::1]'].includes(window.location.hostname);}
const isId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const count=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;
const date=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const author=(value:unknown)=>['admin','customer','system'].includes(value as string);
const validReply=(value:any)=>Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>['id','text','author','channel'].includes(key))&&isId(value.id)&&typeof value.text==='string'&&value.text.length<=240&&author(value.author)&&['Web','E-Mail'].includes(value.channel));
export function validChatConversation(value:any):value is ChatConversation{return Boolean(value&&isId(value.id)&&value.id===value.ownerUid&&value.isTest===true&&typeof value.name==='string'&&value.name.length<=120&&typeof value.lastText==='string'&&value.lastText.length<=200&&date(value.updatedAt)&&['de','en','es','pt','it','fr'].includes(value.locale)&&['lastSequence','customerReadSequence','adminReadSequence','unreadCustomer','unreadAdmin'].every(key=>count(value[key]))&&typeof value.needsReply==='boolean'&&(value.lastAuthor===undefined||author(value.lastAuthor))&&(value.adminReadAt===undefined||date(value.adminReadAt))&&(value.customerReadAt===undefined||date(value.customerReadAt)));}
export function validChatMessage(value:any):value is ChatMessage{return Boolean(value&&isId(value.id)&&isId(value.conversationId)&&value.ownerUid===value.conversationId&&value.isTest===true&&author(value.author)&&typeof value.text==='string'&&value.text.length<=100000&&(value.bookingId===null||isId(value.bookingId))&&date(value.createdAt)&&count(value.sequence)&&value.sequence>0&&['Web','E-Mail'].includes(value.channel)&&['de','en','es','pt','it','fr'].includes(value.locale)&&(value.replyTo===undefined||validReply(value.replyTo)));}

/** Session-bound, same-origin writes. No credentials, token or message content is persisted. */
export function createChatClient({uid,identity,origin,app,databaseId='(default)',emulatorHost,mockUserToken,fetcher=fetch,connectedTest}:{uid:string;identity:()=>ChatIdentity|null;origin:string;app:FirebaseApp;databaseId?:string;emulatorHost?:string;mockUserToken?:EmulatorMockTokenOptions;fetcher?:typeof fetch;connectedTest?:ChatCloudTestBrowserConfig}):ChatClient {
  const url=new URL(origin),project=String(app.options.projectId||'');
  const localHost=emulatorHost||'127.0.0.1:8189';
  if(connectedTest){
    try{if(connectedTest.enabled!==true||connectedTest.environment!=='connected-test'||!isChatCloudTestProjectId(project)||project!==connectedTest.projectId||databaseId!==connectedTest.databaseId||chatCloudTestOrigin(origin)!==connectedTest.origin||connectedTest.firebase.projectId!==project||app.options.apiKey!==connectedTest.firebase.apiKey||app.options.authDomain!==connectedTest.firebase.authDomain||emulatorHost!==undefined||mockUserToken!==undefined)throw new Error();}catch{throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');}
  }else if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!/^demo-kraken-chat[-\w]*$/.test(project)||!/^127\.0\.0\.1:\d{2,5}$/.test(localHost)||Number(localHost.split(':')[1])>65535)throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');
  const current=()=>{const person=identity();if(!person||person.uid!==uid)throw new ChatClientError('SESSION_CHANGED',401);return person;};
  async function request<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T>{
    const person=current(),token=await person.getIdToken();current();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      if(method!=='GET'){
        const capture=await fetcher(new URL('/api/booking/config',url),{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
        if(!capture.ok)throw new ChatClientError('CHAT_UNAVAILABLE',503);current();
      }
      const headers:Record<string,string>={Accept:'application/json',Authorization:`Bearer ${token}`};
      if(body!==undefined)headers['Content-Type']='application/json';
      if(method!=='GET')headers['Idempotency-Key']=key||crypto.randomUUID();
      const response=await fetcher(new URL('/api/kraken-dashboard/chat'+path,url),{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});current();
      const envelope=await response.json();current();if(!response.ok)throw new ChatClientError(envelope?.error?.code||'CHAT_UNAVAILABLE',response.status);
      if(!envelope||!Object.hasOwn(envelope,'data'))throw new ChatClientError('INVALID_SERVER_DATA',502);
      return envelope.data as T;
    }catch(error){if(error instanceof ChatClientError)throw error;throw new ChatClientError('NETWORK_ERROR',503);}finally{clearTimeout(timer);}
  }
  let firestorePromise:Promise<any>|null=null;
  const getDatabase=()=>firestorePromise||=(async()=>{
    const sdk=await import('firebase/firestore');current();
    const db=sdk.getFirestore(app,databaseId);
    // Firebase rejects duplicate connections; this marker is scoped to the app/database instance.
    const connected=connectedDatabases.has(db);
    if(connectedTest&&connected)throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');
    if(!connectedTest&&!connected){const [host,port]=localHost.split(':');sdk.connectFirestoreEmulator(db,host,Number(port),mockUserToken?{mockUserToken}:undefined);connectedDatabases.add(db);}
    return{sdk,db};
  })();
  return{
    async load(conversationId,before){const state=await request<ChatState>('?'+new URLSearchParams({... (conversationId?{conversationId}:{}),... (before?{before:String(before)}:{})}));if(!state||!Array.isArray(state.conversations)||!Array.isArray(state.messages)||typeof state.settings?.responseTime!=='string'||!Array.isArray(state.settings?.quickReplies)||state.settings.quickReplies.some(value=>typeof value!=='string')||typeof state.preferences?.emailNotifications!=='boolean'||typeof state.hasMore!=='boolean'||!(state.nextBefore===null||count(state.nextBefore)))throw new ChatClientError('INVALID_SERVER_DATA',502);return{...state,conversations:state.conversations.filter(validChatConversation),messages:state.messages.filter(validChatMessage)};},
    async send(input,key){const message=await request<ChatMessage>('/messages','POST',input,key);if(!validChatMessage(message)||message.conversationId!==input.conversationId)throw new ChatClientError('INVALID_SERVER_DATA',502);return message;},
    async read(conversationId,sequence){const conversation=await request<ChatConversation>('/read','POST',{conversationId,sequence});if(!validChatConversation(conversation)||conversation.id!==conversationId)throw new ChatClientError('INVALID_SERVER_DATA',502);return conversation;},
    preferences:emailNotifications=>request('/preferences','PATCH',{emailNotifications}),
    settings:input=>request<ChatSettings>('/settings','PATCH',input),
    subscribe(conversationId,onChange,onError){
      let stopped=false;const unsubscribers:(()=>void)[]=[];
      void getDatabase().then(({sdk,db})=>{
        if(stopped)return;current();
        const base=sdk.collection(db,'kraken_chat_conversations');
        if(conversationId)unsubscribers.push(sdk.onSnapshot(sdk.doc(db,'kraken_chat_conversations',conversationId),(snapshot:any)=>{try{current();const row=snapshot.data();if(!stopped)onChange({conversations:validChatConversation(row)&&row.id===conversationId?[row]:[]});}catch(error){onError(error);}},onError));
        else unsubscribers.push(sdk.onSnapshot(sdk.query(base,sdk.orderBy('updatedAt','desc'),sdk.limit(100)),(snapshot:any)=>{try{current();if(!stopped)onChange({conversations:snapshot.docs.map((row:any)=>row.data()).filter(validChatConversation)});}catch(error){onError(error);}},onError));
        if(conversationId)unsubscribers.push(sdk.onSnapshot(sdk.query(sdk.collection(db,'kraken_chat_conversations',conversationId,'messages'),sdk.orderBy('sequence','desc'),sdk.limit(30)),(snapshot:any)=>{try{current();if(!stopped)onChange({messages:snapshot.docs.map((row:any)=>row.data()).filter((row:any)=>validChatMessage(row)&&row.conversationId===conversationId).reverse()});}catch(error){onError(error);}},onError));
      }).catch(error=>{if(!stopped)onError(error);});
      return()=>{stopped=true;unsubscribers.forEach(unsubscribe=>unsubscribe());};
    },
  };
}
const connectedDatabases=new WeakSet<object>();
