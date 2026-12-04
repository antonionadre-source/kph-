import test from 'node:test';
import assert from 'node:assert/strict';
import {photoFit,chatPhotoFormat,prepareChatPhotoCore,CHAT_PHOTO_PREPARED_MAX_BYTES} from '../src/chat/photo-prepare-core';
import {createChatClient} from '../src/chat/client';
test('photo dimensions stay within 2000 pixels without enlargement or aspect-ratio changes',()=>{
 assert.deepEqual(photoFit(4284,5712),{width:1500,height:2000});assert.deepEqual(photoFit(4000,3000),{width:2000,height:1500});assert.deepEqual(photoFit(320,240),{width:320,height:240});
 for(const dimensions of [[0,1],[1,0],[-1,2],[100000,100000],[NaN,1]])assert.throws(()=>photoFit(...dimensions as [number,number]),{code:'CHAT_MEDIA_IMAGE_DIMENSIONS'});
});
test('original signatures are checked before decoding and empty or oversized files cannot be prepared',async()=>{
 assert.equal(chatPhotoFormat(new Uint8Array([255,216,255,0])),'jpeg');assert.equal(chatPhotoFormat(new Uint8Array([137,80,78,71,13,10,26,10])),'png');assert.equal(chatPhotoFormat(new TextEncoder().encode('\0\0\0\x18ftypheic')),'heic');assert.equal(chatPhotoFormat(new TextEncoder().encode('<svg/>')),null);
 await assert.rejects(prepareChatPhotoCore(new File([],'empty.jpg',{type:'image/jpeg'})),{code:'CHAT_MEDIA_FILE_SIZE'});
 await assert.rejects(prepareChatPhotoCore(new File([new Uint8Array(10*1024*1024+1)],'large.jpg',{type:'image/jpeg'})),{code:'CHAT_MEDIA_FILE_SIZE'});
 await assert.rejects(prepareChatPhotoCore(new File(['<svg/>'],'fake.png',{type:'image/png'})),{code:'CHAT_MEDIA_FILE_TYPE'});
});
test('preparation failures and cancellation send no originals, credentials or upload request',async()=>{
 const reservation={id:'a'.repeat(32),ticket:'ticket',url:'http://127.0.0.1:4140/api/kraken-dashboard/chat/media/upload',expiresAt:Date.now()+300000},file=new File(['original'],'private.heic',{type:'image/heic'});
 let requests=0,tokens=0,xhrs=0;const options={uid:'client',identity:()=>({uid:'client',getIdToken:async()=>{tokens++;return'token';}}),origin:'http://127.0.0.1:4140',app:{options:{projectId:'demo-kraken-chat-phase1'}} as any,fetcher:async()=>{requests++;return{ok:true} as Response;},xhrFactory:()=>{xhrs++;throw Error('No XHR permitted');}};
 const failure=createChatClient({...options,preparePhoto:async()=>{throw{code:'CHAT_MEDIA_IMAGE_DECODE'};}});await assert.rejects(failure.media!.upload(file,reservation),{code:'CHAT_MEDIA_IMAGE_DECODE'});
 const oversized=createChatClient({...options,preparePhoto:async()=>new Blob([new Uint8Array(CHAT_PHOTO_PREPARED_MAX_BYTES+1)],{type:'image/jpeg'})});await assert.rejects(oversized.media!.upload(file,reservation),{code:'CHAT_MEDIA_PREPARED_TOO_LARGE'});
 const controller=new AbortController(),cancelled=createChatClient({...options,preparePhoto:async(_file,options)=>new Promise((_resolve,reject)=>{options!.signal!.addEventListener('abort',()=>reject({code:'CHAT_MEDIA_CANCELLED'}),{once:true});})});const pending=cancelled.media!.upload(file,reservation,{signal:controller.signal});controller.abort();await assert.rejects(pending,{code:'CHAT_MEDIA_CANCELLED'});
 assert.equal(requests,0);assert.equal(tokens,0);assert.equal(xhrs,0);
});
