import {CHAT_PHOTO_PREPARED_MAX_BYTES,ChatPhotoPreparationError,prepareChatPhotoCore} from './photo-prepare-core';
export {CHAT_PHOTO_ORIGINAL_MAX_BYTES,CHAT_PHOTO_PREPARED_MAX_BYTES,CHAT_PHOTO_MAX_EDGE,ChatPhotoPreparationError} from './photo-prepare-core';
type PreparationOptions={signal?:AbortSignal;onProgress?:(progress:number)=>void};
type QueueEntry={file:File|null;options:PreparationOptions;resolve:(blob:Blob)=>void;reject:(error:unknown)=>void;abort:()=>void;settled:boolean};
const waiting:QueueEntry[]=[];let running=false;
async function drain(){if(running)return;running=true;try{while(waiting.length){const entry=waiting.shift()!;if(entry.settled||!entry.file)continue;const file=entry.file;entry.file=null;try{const result=await runPreparation(file,entry.options);if(!entry.settled){entry.settled=true;entry.resolve(result);}}catch(error){if(!entry.settled){entry.settled=true;entry.reject(error);}}finally{entry.options.signal?.removeEventListener('abort',entry.abort);}}}finally{running=false;}}
/** One decoder at a time also covers repeated picker actions, limiting mobile memory use. */
export function prepareChatPhoto(file:File,options:PreparationOptions={}):Promise<Blob>{
 if(options.signal?.aborted)return Promise.reject(new ChatPhotoPreparationError('CHAT_MEDIA_CANCELLED'));
 return new Promise((resolve,reject)=>{const entry:QueueEntry={file,options,resolve,reject,settled:false,abort:()=>{if(entry.settled)return;entry.settled=true;entry.file=null;const index=waiting.indexOf(entry);if(index>=0)waiting.splice(index,1);options.signal?.removeEventListener('abort',entry.abort);reject(new ChatPhotoPreparationError('CHAT_MEDIA_CANCELLED'));}};options.signal?.addEventListener('abort',entry.abort,{once:true});waiting.push(entry);void drain();});
}
async function runPreparation(file:File,options:PreparationOptions):Promise<Blob>{
 if(options.signal?.aborted)throw new ChatPhotoPreparationError('CHAT_MEDIA_CANCELLED');
 if(typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined')return prepareChatPhotoCore(file,options);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./photo-prepare.worker.ts',import.meta.url),{type:'module'});let settled=false;
  const finish=(error?:string,blob?:Blob)=>{if(settled)return;settled=true;clearTimeout(timer);options.signal?.removeEventListener('abort',abort);worker.terminate();error?reject(new ChatPhotoPreparationError(error)):resolve(blob!);};
  const abort=()=>finish('CHAT_MEDIA_CANCELLED'),timer=setTimeout(()=>finish('CHAT_MEDIA_PREPARATION_TIMEOUT'),120000);
  worker.onmessage=event=>{const value=event.data;if(typeof value?.progress==='number')options.onProgress?.(Math.min(100,Math.max(0,value.progress)));else if(value?.blob instanceof Blob&&value.blob.type==='image/jpeg'&&value.blob.size>0&&value.blob.size<=CHAT_PHOTO_PREPARED_MAX_BYTES)finish(undefined,value.blob);else finish(typeof value?.error==='string'?value.error:'CHAT_MEDIA_IMAGE_DECODE');};
  worker.onerror=()=>finish('CHAT_MEDIA_PREPARATION_UNAVAILABLE');options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted){abort();return;}worker.postMessage({file});
 });
}
