import crypto from 'node:crypto';
import {isChatProductionServerConfig,CHAT_PRODUCTION_ORIGIN,CHAT_PRODUCTION_SUPABASE_URL} from './chat-production-config.ts';
import {DashboardError} from './dashboard-domain.ts';

export const CHAT_MEDIA_MAX_BYTES=10*1024*1024;
export const CHAT_MEDIA_PREPARED_MAX_BYTES=3.5*1024*1024;
export const CHAT_MEDIA_TOKEN_MS=5*60*1000;
export const CHAT_MEDIA_RESERVATION_MS=15*60*1000;
export const CHAT_MEDIA_DOMAINS={upload:'kraken-chat-media-upload-v1',receipt:'kraken-chat-media-receipt-v1',access:'kraken-chat-media-access-v1'} as const;
export interface ChatMediaConfig {isTest:boolean;provider:'supabase';projectId:string;bucket:string;origin:string;ingestOrigin:string;secret:string;supabaseUrl:string;supabaseSecret:string}
export interface ChatMediaUploadClaims {
 v:1;purpose:'upload';projectId:string;bucket:string;aud:string;origin:string;mediaId:string;ownerUid:string;
 conversationId:string;uploaderUid:string;nonce:string;objectPrefix:string;iat:number;exp:number;maxBytes:number;
}
export interface ChatMediaObject {path:string;generation:string;bytes:number;width:number;height:number;sha256:string;mime:'image/jpeg'}
export interface ChatMediaReceiptClaims {
 v:1;purpose:'receipt';projectId:string;bucket:string;mediaId:string;ownerUid:string;conversationId:string;uploaderUid:string;
 nonce:string;iat:number;exp:number;sourceBytes:number;sourceFormat:'jpeg'|'png'|'heic';full:ChatMediaObject;thumbnail:ChatMediaObject;
}
const configs=new WeakSet<object>();
/** Storage is an explicit environment-specific opt-in, never inherited from TEST. */
export function readChatMediaConfig(env:NodeJS.ProcessEnv,connected:{projectId:string;origin:string}|null):ChatMediaConfig|null {
 if(env.KRAKEN_CHAT_MEDIA_ENABLED!=='true')return null;
 const production=isChatProductionServerConfig(connected);
 if(production){if(env.VERCEL_ENV!=='production'||connected.origin!==CHAT_PRODUCTION_ORIGIN)throw new DashboardError('CHAT_MEDIA_PRODUCTION_CONFIGURATION_REQUIRED',503);}
 else if(!connected||connected.projectId!=='kraken-chat-test'||env.VERCEL_ENV==='production'||env.NODE_ENV==='production'&&env.VERCEL_ENV!=='preview')throw new DashboardError('CHAT_MEDIA_TEST_ONLY',503);
 const bucket=env.KRAKEN_CHAT_MEDIA_BUCKET||'',secret=env.KRAKEN_CHAT_MEDIA_SECRET||'',supabaseSecret=env.KRAKEN_CHAT_MEDIA_SUPABASE_SECRET||'';
 if(env.KRAKEN_CHAT_MEDIA_PROVIDER!=='supabase'||bucket!==(production?'kraken-chat-private-production':'kraken-chat-private-test')||!/^[A-Za-z0-9_-]{43,256}$/.test(secret)||!/^sb_secret_[A-Za-z0-9_-]{20,200}$/.test(supabaseSecret))throw new DashboardError('CHAT_MEDIA_CONFIGURATION_REQUIRED',503);
 let endpoint:URL;try{endpoint=new URL(env.KRAKEN_CHAT_MEDIA_SUPABASE_URL||'');}catch{throw new DashboardError('CHAT_MEDIA_CONFIGURATION_REQUIRED',503);}
 if(endpoint.protocol!=='https:'||!/^([a-z0-9]{20})\.supabase\.co$/.test(endpoint.hostname)||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||endpoint.port)throw new DashboardError('CHAT_MEDIA_CONFIGURATION_REQUIRED',503);
 if(production&&endpoint.origin!==CHAT_PRODUCTION_SUPABASE_URL)throw new DashboardError('CHAT_MEDIA_PRODUCTION_CONFIGURATION_REQUIRED',503);
 const result:ChatMediaConfig={isTest:!production,provider:'supabase',projectId:connected.projectId,bucket,origin:connected.origin,ingestOrigin:connected.origin,secret,supabaseUrl:endpoint.origin,supabaseSecret};configs.add(result);return Object.freeze(result);
}
export function assertChatMediaConfig(config:ChatMediaConfig){if(!config||!configs.has(config))throw new DashboardError('CHAT_MEDIA_CONFIGURATION_REQUIRED',503);}
export function signChatMediaToken(payload:object,purpose:keyof typeof CHAT_MEDIA_DOMAINS,secret:string):string {
 const encoded=Buffer.from(JSON.stringify(payload)).toString('base64url');
 return encoded+'.'+crypto.createHmac('sha256',secret).update(CHAT_MEDIA_DOMAINS[purpose]+'\n'+encoded).digest('base64url');
}
/** Domain-separated signatures cannot turn an upload capability into a receipt or download. */
export function verifyChatMediaToken(token:unknown,purpose:keyof typeof CHAT_MEDIA_DOMAINS,secret:string,now:number,allowExpiredReceipt=false):any {
 try{
  if(typeof token!=='string'||token.length>12000)throw new Error();
  const parts=token.split('.');if(parts.length!==2||!parts.every(part=>/^[A-Za-z0-9_-]+$/.test(part)))throw new Error();
  const expected=crypto.createHmac('sha256',secret).update(CHAT_MEDIA_DOMAINS[purpose]+'\n'+parts[0]).digest();
  const supplied=Buffer.from(parts[1],'base64url');if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))throw new Error();
  const value=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  const previousReceipt=purpose==='receipt'&&allowExpiredReceipt;
  if(!value||Array.isArray(value)||value.v!==1||value.purpose!==purpose||!Number.isSafeInteger(value.iat)||!Number.isSafeInteger(value.exp)||value.iat>now+10000||!previousReceipt&&(value.iat<now-CHAT_MEDIA_TOKEN_MS-10000||value.exp<=now)||value.exp>value.iat+CHAT_MEDIA_TOKEN_MS||value.exp<=value.iat)throw new Error();
  return value;
 }catch{throw new DashboardError('CHAT_MEDIA_TOKEN_INVALID',403);}
}
