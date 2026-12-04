import {prepareChatPhotoCore} from './photo-prepare-core';
// A terminated worker releases the original, decoded pixels and WASM heap on cancellation.
self.onmessage=async(event:MessageEvent<{file:File}>)=>{try{const blob=await prepareChatPhotoCore(event.data.file,{onProgress:progress=>(self as any).postMessage({progress})});(self as any).postMessage({blob});}catch(error){(self as any).postMessage({error:typeof error==='object'&&error&&'code'in error?String(error.code):'CHAT_MEDIA_IMAGE_DECODE'});}};
