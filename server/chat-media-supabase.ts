import crypto from 'node:crypto';
import {DashboardError} from './dashboard-domain.ts';
import {assertChatMediaConfig,CHAT_MEDIA_PREPARED_MAX_BYTES,type ChatMediaConfig} from './chat-media-config.ts';
import type {ChatMediaStorage} from './chat-media-service.ts';

const pathPattern=/^chat\/[A-Za-z0-9_-]{1,128}\/[a-f0-9]{32}\/(?:full|thumb)\.jpg$/;
const hex=/^[a-f0-9]{64}$/;
const digest=(data:Buffer|string)=>crypto.createHash('sha256').update(data).digest('hex');
/** Application revision for an immutable path, not a fictitious GCS generation. */
export const chatMediaObjectRevision=(path:string,nonceHash:string,sha256:string)=>digest(path+'\n'+nonceHash+'\n'+sha256);
type Stored={bytes:number;mime:string;sha256:string;generation:string;nonceHash:string};

/** A dedicated Supabase Free project supplies storage only; Firebase remains the identity/database. */
export function createChatSupabaseStorage(config:ChatMediaConfig,fetcher:typeof fetch=fetch):ChatMediaStorage {
 assertChatMediaConfig(config);
 const environment=config.isTest?'kraken-chat-test':'kraken-chat-production';
 const escaped=(path:string)=>{if(!pathPattern.test(path))throw new DashboardError('CHAT_MEDIA_PATH_INVALID',400);return path.split('/').map(encodeURIComponent).join('/');};
 async function call(path:string,options:RequestInit={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
  try{return await fetcher(config.supabaseUrl+'/storage/v1/'+path,{...options,headers:{apikey:config.supabaseSecret,...options.headers},redirect:'error',cache:'no-store',signal:controller.signal});}
  catch{throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);}finally{clearTimeout(timer);}
 }
 async function verifyBucket(){
  const response=await call('bucket/'+encodeURIComponent(config.bucket));if(!response.ok)throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);
  let value:any;try{value=await response.json();}catch{throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);}
  if(value.id!==config.bucket||value.public!==false||!Number.isSafeInteger(Number(value.file_size_limit))||Number(value.file_size_limit)<1||Number(value.file_size_limit)>CHAT_MEDIA_PREPARED_MAX_BYTES||!Array.isArray(value.allowed_mime_types)||value.allowed_mime_types.length!==1||value.allowed_mime_types[0]!=='image/jpeg')throw new DashboardError('CHAT_MEDIA_PRIVATE_BUCKET_REQUIRED',503);
 }
 async function stat(path:string,revision?:string):Promise<Stored|null>{
  const encoded=escaped(path);if(revision!==undefined&&!hex.test(revision))throw new DashboardError('CHAT_MEDIA_REVISION_INVALID',400);await verifyBucket();
  const response=await call('object/info/'+encodeURIComponent(config.bucket)+'/'+encoded);if(response.status===404||response.status===400){const error=await response.json().catch(()=>null);if(response.status===404||String(error?.statusCode)==='404'||error?.error==='not_found'||error?.code==='NoSuchKey')return null;throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);}if(!response.ok)throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);
  const row:any=await response.json(),metadata=row.metadata;
  if(row.bucket_id!==config.bucket||row.name!==path||row.is_delete_marker===true||!Number.isSafeInteger(row.size)||row.size<1||row.size>CHAT_MEDIA_PREPARED_MAX_BYTES||row.content_type!=='image/jpeg'||metadata?.environment!==environment||!config.isTest&&metadata?.project_id!==config.projectId||!hex.test(metadata?.sha256||'')||!hex.test(metadata?.nonce_hash||'')||metadata?.revision!==chatMediaObjectRevision(path,metadata.nonce_hash,metadata.sha256))throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);
  if(revision&&revision!==metadata.revision)return null;
  return{bytes:row.size,mime:row.content_type,sha256:metadata.sha256,generation:metadata.revision,nonceHash:metadata.nonce_hash};
 }
 async function read(path:string,revision:string){
  const info=await stat(path,revision);if(!info)throw new DashboardError('NOT_FOUND',404);
  const response=await call('object/authenticated/'+encodeURIComponent(config.bucket)+'/'+escaped(path));if(!response.ok)throw new DashboardError(response.status===404?'NOT_FOUND':'CHAT_MEDIA_STORAGE_UNAVAILABLE',response.status===404?404:503);
  if(response.headers.get('Content-Length')&&Number(response.headers.get('Content-Length'))>CHAT_MEDIA_PREPARED_MAX_BYTES)throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);
  const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==info.bytes||bytes.length>CHAT_MEDIA_PREPARED_MAX_BYTES||digest(bytes)!==info.sha256)throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);return bytes;
 }
 async function putCleanWithHash(path:string,data:Buffer,sha256:string,nonceHash:string){
  if(!Buffer.isBuffer(data)||!data.length||data.length>CHAT_MEDIA_PREPARED_MAX_BYTES||data[0]!==0xff||data[1]!==0xd8||!hex.test(sha256)||digest(data)!==sha256||!hex.test(nonceHash))throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',400);
  await verifyBucket();const revision=chatMediaObjectRevision(path,nonceHash,sha256),metadata={environment,...(!config.isTest?{project_id:config.projectId}:{}),sha256,nonce_hash:nonceHash,revision};
  const response=await call('object/'+encodeURIComponent(config.bucket)+'/'+escaped(path),{method:'POST',headers:{'Content-Type':'image/jpeg','Cache-Control':'private, no-store','x-upsert':'false','x-metadata':Buffer.from(JSON.stringify(metadata)).toString('base64')},body:data as unknown as BodyInit});
  if(!response.ok&&![400,409].includes(response.status))throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);
  const stored=await stat(path,revision);if(!stored||stored.sha256!==sha256||stored.bytes!==data.length||stored.nonceHash!==nonceHash)throw new DashboardError('CHAT_MEDIA_UPLOAD_CONFLICT',409);return{generation:revision};
 }
 return{
  stat,read,
  async putClean(path,data,sha256,nonce){if(!/^[A-Za-z0-9_-]{32}$/.test(nonce))throw new DashboardError('CHAT_MEDIA_TOKEN_INVALID',403);return putCleanWithHash(path,data,sha256,digest(nonce));},
  async remove(path,revision){
   // Paths are create-only and tombstoned before deletion; Supabase has no GCS
   // generation-match DELETE. An explicit revision still must match metadata.
   const current=await stat(path,revision);if(!current)return;
   const response=await call('object/'+encodeURIComponent(config.bucket),{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})});if(!response.ok&&response.status!==404)throw new DashboardError('CHAT_MEDIA_STORAGE_UNAVAILABLE',503);
  },
  async copy(source,path,revision){const info=await stat(source,revision);if(!info)throw new DashboardError('NOT_FOUND',404);return putCleanWithHash(path,await read(source,revision),info.sha256,info.nonceHash);},
 };
}
