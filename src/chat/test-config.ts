import type {FirebaseOptions} from 'firebase/app';

export const KRAKEN_PRODUCTION_FIREBASE_PROJECT='vivid-kite-477020-h6';
export const KRAKEN_PRODUCTION_HOSTS=['krakenpfm.ch','www.krakenpfm.ch'] as const;
export class ChatTestConfigurationError extends Error {constructor(public code:string){super(code);}}
export function isChatCloudTestProjectId(value:unknown):value is string {
  return typeof value==='string'&&(value==='kraken-chat-test'||/^kraken-chat-test-[a-z0-9][a-z0-9-]{0,11}[a-z0-9]$/.test(value))
    &&value.length<=30&&value!==KRAKEN_PRODUCTION_FIREBASE_PROJECT;
}
export function chatCloudTestOrigin(value:unknown):string {
  if(typeof value!=='string')throw new ChatTestConfigurationError('CHAT_TEST_ORIGIN_REQUIRED');
  let url:URL;try{url=new URL(value);}catch{throw new ChatTestConfigurationError('CHAT_TEST_ORIGIN_REQUIRED');}
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username||url.password||url.pathname!=='/'||url.search||url.hash||KRAKEN_PRODUCTION_HOSTS.includes(url.hostname as any)
    ||url.protocol!=='https:'&&!(loopback&&url.protocol==='http:'))throw new ChatTestConfigurationError('CHAT_TEST_ORIGIN_REQUIRED');
  return url.origin;
}
export interface ChatTestCapability {enabled:true;environment:'connected-test';projectId:string;databaseId:string;origin:string}
export interface ChatCloudTestBrowserConfig extends ChatTestCapability {firebase:FirebaseOptions}
const publicFirebaseKeys=new Set(['apiKey','authDomain','projectId','appId','messagingSenderId','storageBucket','measurementId']);
/** Public build configuration contains no service account or provider credentials. */
export function readChatCloudTestBrowserConfig(env:Record<string,unknown>,actualOrigin:string):ChatCloudTestBrowserConfig|null {
  if(env.VITE_KRAKEN_CHAT_TEST_ENABLED!=='true')return null;
  const origin=chatCloudTestOrigin(env.VITE_KRAKEN_CHAT_TEST_ORIGIN);
  if(chatCloudTestOrigin(actualOrigin)!==origin)throw new ChatTestConfigurationError('CHAT_TEST_ORIGIN_MISMATCH');
  let firebase:any;try{firebase=JSON.parse(String(env.VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG||''));}catch{throw new ChatTestConfigurationError('CHAT_TEST_FIREBASE_CONFIG_REQUIRED');}
  if(!firebase||typeof firebase!=='object'||Array.isArray(firebase)||Object.keys(firebase).some(key=>!publicFirebaseKeys.has(key))
    ||!isChatCloudTestProjectId(firebase.projectId)||typeof firebase.apiKey!=='string'||!/^AIza[-_A-Za-z0-9]{20,100}$/.test(firebase.apiKey)
    ||typeof firebase.appId!=='string'||!/^1:\d+:web:[-_A-Za-z0-9]+$/.test(firebase.appId)
    ||firebase.authDomain!==firebase.projectId+'.firebaseapp.com')throw new ChatTestConfigurationError('CHAT_TEST_FIREBASE_CONFIG_REQUIRED');
  const databaseId=String(env.VITE_KRAKEN_CHAT_TEST_DATABASE_ID||'');
  if(databaseId!=='(default)'&&!/^chat-test-[a-z0-9-]{1,40}$/.test(databaseId))throw new ChatTestConfigurationError('CHAT_TEST_DATABASE_REQUIRED');
  return Object.freeze({enabled:true,environment:'connected-test',projectId:firebase.projectId,databaseId,origin,firebase:Object.freeze({...firebase})});
}
export function matchingChatTestCapability(config:ChatCloudTestBrowserConfig,capability:any):capability is ChatTestCapability {
  return Boolean(capability?.enabled===true&&capability.environment==='connected-test'&&capability.projectId===config.projectId&&capability.databaseId===config.databaseId&&capability.origin===config.origin);
}
export function currentChatCloudTestBrowserConfig():ChatCloudTestBrowserConfig|null {
  return typeof window==='undefined'?null:readChatCloudTestBrowserConfig((import.meta as any).env||{},window.location.origin);
}
