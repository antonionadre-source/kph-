export const CHAT_PHOTO_ORIGINAL_MAX_BYTES=10*1024*1024;
export const CHAT_PHOTO_PREPARED_MAX_BYTES=3.5*1024*1024;
export const CHAT_PHOTO_MAX_EDGE=2000;
const MAX_SOURCE_PIXELS=64*1000*1000;
export class ChatPhotoPreparationError extends Error{constructor(public code:string){super(code);}}
type Format='jpeg'|'png'|'heic';
type Decoded={source:CanvasImageSource;width:number;height:number;close:()=>void};
export function photoFit(width:number,height:number,maxEdge=CHAT_PHOTO_MAX_EDGE){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width*height>MAX_SOURCE_PIXELS)throw new ChatPhotoPreparationError('CHAT_MEDIA_IMAGE_DIMENSIONS');
 const scale=Math.min(1,maxEdge/Math.max(width,height));return{width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
export function chatPhotoFormat(header:Uint8Array):Format|null{
 if(header[0]===255&&header[1]===216&&header[2]===255)return'jpeg';
 if([137,80,78,71,13,10,26,10].every((value,index)=>header[index]===value))return'png';
 const ascii=(start:number,end:number)=>String.fromCharCode(...header.slice(start,end));
 if(ascii(4,8)==='ftyp'&&/heic|heix|hevc|hevx|heim|heis|mif1|msf1/.test(ascii(8,Math.min(header.length,80))))return'heic';
 return null;
}
function check(signal?:AbortSignal){if(signal?.aborted)throw new ChatPhotoPreparationError('CHAT_MEDIA_CANCELLED');}
function canvas(width:number,height:number):HTMLCanvasElement|OffscreenCanvas{
 if(typeof OffscreenCanvas!=='undefined')return new OffscreenCanvas(width,height);
 if(typeof document==='undefined')throw new ChatPhotoPreparationError('CHAT_MEDIA_PREPARATION_UNAVAILABLE');
 const value=document.createElement('canvas');value.width=width;value.height=height;return value;
}
function context(value:HTMLCanvasElement|OffscreenCanvas){const ctx=value.getContext('2d',{alpha:false,colorSpace:'srgb'}) as CanvasRenderingContext2D|null;if(!ctx)throw new ChatPhotoPreparationError('CHAT_MEDIA_PREPARATION_UNAVAILABLE');return ctx;}
async function nativeImage(file:File,signal?:AbortSignal):Promise<Decoded>{
 if(typeof createImageBitmap==='function'){
  const image=await createImageBitmap(file,{imageOrientation:'from-image'});try{check(signal);photoFit(image.width,image.height);}catch(error){image.close();throw error;}return{source:image,width:image.width,height:image.height,close:()=>image.close()};
 }
 if(typeof document==='undefined')throw new ChatPhotoPreparationError('CHAT_MEDIA_PREPARATION_UNAVAILABLE');
 return new Promise((resolve,reject)=>{const image=new Image(),url=URL.createObjectURL(file);let stopped=false;const cleanup=()=>{signal?.removeEventListener('abort',abort);URL.revokeObjectURL(url);};const fail=()=>{if(stopped)return;stopped=true;cleanup();reject(new ChatPhotoPreparationError(signal?.aborted?'CHAT_MEDIA_CANCELLED':'CHAT_MEDIA_IMAGE_DECODE'));};const abort=()=>{image.src='';fail();};image.onload=()=>{if(stopped)return;stopped=true;signal?.removeEventListener('abort',abort);try{photoFit(image.naturalWidth,image.naturalHeight);resolve({source:image,width:image.naturalWidth,height:image.naturalHeight,close:cleanup});}catch(error){cleanup();reject(error);}};image.onerror=fail;signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}image.src=url;});
}
async function heicImage(file:File,signal?:AbortSignal):Promise<Decoded>{
 check(signal);
 // This pinned decoder and its embedded WASM form a separate local chunk, loaded only for HEIC.
 const {default:factory}=await import('libheif-js/libheif-wasm/libheif-bundle.mjs');check(signal);
 const lib:any=await factory(),decoder=new lib.HeifDecoder();let images:any[]=[];
 try{
  images=decoder.decode(new Uint8Array(await file.arrayBuffer()));check(signal);const image=images.find(value=>value.is_primary?.())||images[0];if(!image)throw new ChatPhotoPreparationError('CHAT_MEDIA_IMAGE_DECODE');
  const width=image.get_width(),height=image.get_height(),target=photoFit(width,height);
  const pixels=await new Promise<{data:Uint8ClampedArray;width:number;height:number}>((resolve,reject)=>image.display({data:new Uint8ClampedArray(width*height*4),width,height},(value:any)=>value?resolve(value):reject(new ChatPhotoPreparationError('CHAT_MEDIA_IMAGE_DECODE'))));check(signal);
  const rgba=new ImageData(pixels.data,width,height);
  if(typeof createImageBitmap==='function'){
   const bitmap=await createImageBitmap(rgba,{resizeWidth:target.width,resizeHeight:target.height,resizeQuality:'high'});if(signal?.aborted){bitmap.close();check(signal);}return{source:bitmap,width:bitmap.width,height:bitmap.height,close:()=>bitmap.close()};
  }
  const small=canvas(target.width,target.height),ctx=context(small),output=ctx.createImageData(target.width,target.height);
  for(let y=0;y<target.height;y++)for(let x=0;x<target.width;x++){const source=(Math.floor(y*height/target.height)*width+Math.floor(x*width/target.width))*4,destination=(y*target.width+x)*4;for(let channel=0;channel<4;channel++)output.data[destination+channel]=pixels.data[source+channel];}
  ctx.putImageData(output,0,0);return{source:small,width:target.width,height:target.height,close:()=>{small.width=small.height=1;}};
 }finally{for(const image of images)image.free?.();}
}
async function encode(value:HTMLCanvasElement|OffscreenCanvas,quality:number):Promise<Blob>{
 if('convertToBlob'in value)return value.convertToBlob({type:'image/jpeg',quality});
 return new Promise((resolve,reject)=>value.toBlob(blob=>blob?resolve(blob):reject(new ChatPhotoPreparationError('CHAT_MEDIA_IMAGE_ENCODE')),'image/jpeg',quality));
}
/** Preparation is a transport optimization. The server must independently decode and strip metadata. */
export async function prepareChatPhotoCore(file:File,{signal,onProgress}:{signal?:AbortSignal;onProgress?:(progress:number)=>void}={}):Promise<Blob>{
 check(signal);if(!Number.isSafeInteger(file.size)||file.size<1||file.size>CHAT_PHOTO_ORIGINAL_MAX_BYTES)throw new ChatPhotoPreparationError('CHAT_MEDIA_FILE_SIZE');
 const header=new Uint8Array(await file.slice(0,512*1024).arrayBuffer()),format=chatPhotoFormat(header);if(!format)throw new ChatPhotoPreparationError('CHAT_MEDIA_FILE_TYPE');check(signal);onProgress?.(10);
 if(format==='png'&&header.length>=24){const view=new DataView(header.buffer,header.byteOffset,header.byteLength);photoFit(view.getUint32(16),view.getUint32(20));}
 let decoded:Decoded|undefined,target:HTMLCanvasElement|OffscreenCanvas|undefined;
 try{
  try{decoded=await nativeImage(file,signal);}catch(error){check(signal);if(format!=='heic')throw error;decoded=await heicImage(file,signal);}check(signal);onProgress?.(55);
  const fit=photoFit(decoded.width,decoded.height);target=canvas(fit.width,fit.height);const ctx=context(target);ctx.fillStyle='#fff';ctx.fillRect(0,0,fit.width,fit.height);ctx.drawImage(decoded.source,0,0,fit.width,fit.height);decoded.close();decoded=undefined;check(signal);onProgress?.(75);
  for(const quality of [.88,.76,.64,.5,.38]){check(signal);const result=await encode(target,quality);check(signal);if(result.type==='image/jpeg'&&result.size>0&&result.size<=CHAT_PHOTO_PREPARED_MAX_BYTES){onProgress?.(100);return result;}}
  throw new ChatPhotoPreparationError('CHAT_MEDIA_PREPARED_TOO_LARGE');
 }catch(error){if(error instanceof ChatPhotoPreparationError)throw error;throw new ChatPhotoPreparationError('CHAT_MEDIA_IMAGE_DECODE');}
 finally{decoded?.close();if(target)target.width=target.height=1;}
}
