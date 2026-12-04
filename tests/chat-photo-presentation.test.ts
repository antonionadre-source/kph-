import test from 'node:test';
import assert from 'node:assert/strict';
import {chatPhotoGridCount,resolveChatPhotoSource,safeChatPhotos} from '../src/chat/photo-presentation.ts';

test('photo presentation accepts only same-origin HTTP(S) and caller-owned same-origin object URLs',()=>{
 const origin='https://kraken.example';
 assert.equal(resolveChatPhotoSource('/private/photo?id=TEST',origin),origin+'/private/photo?id=TEST');
 assert.equal(resolveChatPhotoSource(origin+'/photo.webp',origin),origin+'/photo.webp');
 assert.equal(resolveChatPhotoSource('blob:'+origin+'/test-object-123',origin),'blob:'+origin+'/test-object-123');
 for(const source of['https://other.example/photo.webp','//other.example/photo','data:image/png;base64,TEST','javascript:alert(1)','file:///private/photo','blob:https://other.example/test','blob:null/test','blob:'+origin+'/test?extra=1','https://user:password@kraken.example/photo','/photo\n'])assert.equal(resolveChatPhotoSource(source,origin),null);
});

test('invalid photos and duplicate identifiers are omitted and an external thumbnail never becomes an image source',()=>{
 const safe=safeChatPhotos([
  {id:'first',src:'/real.jpg',thumbnail:'https://external.example/track.jpg',alt:'A real supplied image'},
  {id:'first',src:'/duplicate.jpg',alt:'Duplicate'},
  {id:'blocked',src:'data:image/png;base64,TEST',alt:'Blocked'},
  {id:'second',src:'/second.png',thumbnail:'/small.png',alt:'Second'},
 ],'https://kraken.example');
 assert.equal(safe.length,2);assert.equal(safe[0].thumbnail,undefined);assert.equal(safe[0].src,'https://kraken.example/real.jpg');assert.equal(safe[1].thumbnail,'https://kraken.example/small.png');
});

test('the grid shows at most four photographs and labels only the additional photographs after the fourth',()=>{
 assert.deepEqual(chatPhotoGridCount(0),{visible:0,additional:0,single:false});
 assert.deepEqual(chatPhotoGridCount(1),{visible:1,additional:0,single:true});
 assert.deepEqual(chatPhotoGridCount(2),{visible:2,additional:0,single:false});
 assert.deepEqual(chatPhotoGridCount(5),{visible:4,additional:1,single:false});
 assert.deepEqual(chatPhotoGridCount(8),{visible:4,additional:4,single:false});
 assert.deepEqual(chatPhotoGridCount(NaN),{visible:0,additional:0,single:false});
});
