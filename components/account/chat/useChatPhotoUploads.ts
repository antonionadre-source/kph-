import {useEffect,useRef,useState} from 'react';
import type {ChatMediaClient,ChatMediaReservation,ChatPhotoReference} from '../../../src/chat/types';

export type PhotoDraft={id:string;file:File;preview:string;progress:number;status:'queued'|'preparing'|'uploading'|'ready'|'failed';error?:string;reference?:ChatPhotoReference;reservation?:ChatMediaReservation;receipt?:string;key:string};
export type MediaLimits={enabled:boolean;maxBytes:number;maxFiles:number;monthlyLimit:number};
export function photoSelectionError(files:readonly File[],existing:number,limits:MediaLimits):string|null{
 if(!limits.enabled)return 'CHAT_MEDIA_DISABLED';
 if(existing+files.length>Math.min(8,limits.maxFiles))return 'CHAT_MEDIA_FILE_LIMIT';
 if(files.some(file=>file.size<1||file.size>Math.min(10*1024*1024,limits.maxBytes)))return 'CHAT_MEDIA_FILE_SIZE';
 if(files.some(file=>!/^image\/(jpeg|png|heic|heif)$/i.test(file.type)&&!(file.type===''&&/\.(jpe?g|png|heic|heif)$/i.test(file.name))))return 'CHAT_MEDIA_FILE_TYPE';
 return null;
}
export function useChatPhotoUploads(media:ChatMediaClient|undefined,limits:MediaLimits,conversationId:string|null,bookingId:string){
 const [rows,setRows]=useState<PhotoDraft[]>([]),[error,setError]=useState('');
 const drafts=useRef(new Map<string,PhotoDraft>()),controllers=useRef(new Map<string,AbortController>()),mounted=useRef(false),scope=useRef('');
 const currentScope=(conversationId||'')+'\0'+bookingId;scope.current=currentScope;
 const publish=()=>{if(mounted.current)setRows([...drafts.current.values()]);};
 function remove(id:string){const row=drafts.current.get(id);if(!row)return;drafts.current.delete(id);controllers.current.get(id)?.abort();controllers.current.delete(id);URL.revokeObjectURL(row.preview);if(row.reservation&&media)void media.cancel(row.reservation.id,row.key+'-cancel').catch(()=>{});publish();}
 useEffect(()=>{mounted.current=true;setError('');setRows([]);return()=>{mounted.current=false;for(const row of drafts.current.values()){controllers.current.get(row.id)?.abort();URL.revokeObjectURL(row.preview);if(row.reservation&&media)void media.cancel(row.reservation.id,row.key+'-cancel').catch(()=>{});}controllers.current.clear();drafts.current.clear();};},[media,currentScope]);
 async function upload(id:string){
  const row=drafts.current.get(id),target=currentScope;if(!row||!media||!conversationId||controllers.current.has(id))return;
  const controller=new AbortController();controllers.current.set(id,controller);row.status='uploading';row.error='';row.progress=0;publish();
  const active=()=>mounted.current&&scope.current===target&&drafts.current.get(id)===row&&!controller.signal.aborted;
  try{
   if(!row.reservation||(!row.receipt&&row.reservation.expiresAt<=Date.now()+1000)){const reservations=await media.reserve({conversationId,...(bookingId?{bookingId}:{}),files:[{bytes:row.file.size,type:row.file.type||(/\.png$/i.test(row.file.name)?'image/png':/\.hei[cf]$/i.test(row.file.name)?'image/heic':'image/jpeg')}]},row.key);if(!active()){if(reservations[0])void media.cancel(reservations[0].id,row.key+'-cancel').catch(()=>{});return;}row.reservation=reservations[0];row.receipt=undefined;}
   if(!row.reservation)throw Error('CHAT_MEDIA_UNAVAILABLE');
   if(!row.receipt)row.receipt=await media.upload(row.file,row.reservation,{signal:controller.signal,onPhase:phase=>{if(active()){row.status=phase;publish();}},onProgress:percent=>{if(active()){row.progress=percent;publish();}}});
   if(!active())return;
   row.reference=await media.finalize(row.reservation.id,row.receipt,row.key+'-finalize');
   if(!active())return;row.status='ready';row.progress=100;publish();
  }catch(cause){if(active()){row.status='failed';row.error=typeof cause==='object'&&cause&&'code'in cause?String(cause.code):'CHAT_MEDIA_UNAVAILABLE';publish();}}
  finally{if(controllers.current.get(id)===controller)controllers.current.delete(id);}
 }
 function add(files:readonly File[]){const invalid=photoSelectionError(files,drafts.current.size,limits);if(invalid){setError(invalid);return;}setError('');const ids:string[]=[];for(const file of files){const id=crypto.randomUUID();drafts.current.set(id,{id,file,preview:URL.createObjectURL(file),progress:0,status:'queued',key:'photo-'+id});ids.push(id);}publish();void(async()=>{for(const id of ids)await upload(id);})();}
 // Ownership transfers to the idempotent message queue; cleanup must never delete a possibly delivered photo.
 function take():ChatPhotoReference[]{const selected=[...drafts.current.values()];if(selected.some(row=>row.status!=='ready'||!row.reference))return[];const references=selected.map(row=>row.reference!);for(const row of selected){URL.revokeObjectURL(row.preview);drafts.current.delete(row.id);}publish();return references;}
 return{rows,error,add,remove,retry:(id:string)=>void upload(id),take,busy:rows.some(row=>row.status==='queued'||row.status==='preparing'||row.status==='uploading'),ready:rows.length>0&&rows.every(row=>row.status==='ready'),clearError:()=>setError('')};
}
