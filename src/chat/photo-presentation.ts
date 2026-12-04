/** Presentation records are supplied by an authorized caller, never synthesized here. */
export interface ChatPhotoView {id:string;src:string;thumbnail?:string;alt:string}

/** Chat previews never fetch third-party, data, credential-bearing or opaque URLs. */
export function resolveChatPhotoSource(value:unknown,origin:string):string|null{
 if(typeof value!=='string'||!value||value.length>8192||value!==value.trim()||/[\u0000-\u001f\u007f]/.test(value))return null;
 try{
  const base=new URL(origin);if(!['http:','https:'].includes(base.protocol)||base.username||base.password)return null;
  const url=new URL(value,base.origin+'/');
  if(url.protocol==='blob:'){
   const prefix='blob:'+base.origin+'/';return url.href.startsWith(prefix)&&/^[A-Za-z0-9-]+$/.test(url.href.slice(prefix.length))?url.href:null;
  }
  return ['http:','https:'].includes(url.protocol)&&url.origin===base.origin&&!url.username&&!url.password?url.href:null;
 }catch{return null;}
}

export function safeChatPhotos(photos:readonly ChatPhotoView[],origin:string):ChatPhotoView[]{
 const ids=new Set<string>(),result:ChatPhotoView[]=[];
 for(const photo of photos){
  if(!photo||typeof photo.id!=='string'||!photo.id||photo.id.length>256||ids.has(photo.id))continue;
  const src=resolveChatPhotoSource(photo.src,origin);if(!src)continue;
  const thumbnail=photo.thumbnail?resolveChatPhotoSource(photo.thumbnail,origin):null;
  ids.add(photo.id);result.push({id:photo.id,src,...(thumbnail?{thumbnail}:{}),alt:typeof photo.alt==='string'?photo.alt.slice(0,1000):''});
 }
 return result;
}

/** The fourth tile remains visible; its overlay counts additional photos after it. */
export function chatPhotoGridCount(count:number){
 const total=Number.isSafeInteger(count)&&count>0?count:0;
 return{visible:Math.min(total,4),additional:Math.max(0,total-4),single:total===1};
}
