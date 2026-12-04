import test from 'node:test';
import assert from 'node:assert/strict';
import {photoSelectionError} from '../components/account/chat/useChatPhotoUploads';
import {directChatText,type DirectChatKey} from '../src/chat/direct-copy';
const limits={enabled:true,maxBytes:10*1024*1024,maxFiles:8,monthlyLimit:50};
const file=(name='test.jpg',type='image/jpeg',size=1)=>new File([new Uint8Array(size)],name,{type});
test('photo selection bounds originals and total message count before reserving private storage',()=>{
 assert.equal(photoSelectionError([file()],0,limits),null);
 assert.equal(photoSelectionError([file('test.heic','image/heic')],7,limits),null);
 assert.equal(photoSelectionError([file('test.heif','image/heif')],0,limits),null);
 assert.equal(photoSelectionError([file('test.png','')],0,limits),null);
 assert.equal(photoSelectionError([file()],8,limits),'CHAT_MEDIA_FILE_LIMIT');
 assert.equal(photoSelectionError([file('large.jpg','image/jpeg',limits.maxBytes+1)],0,limits),'CHAT_MEDIA_FILE_SIZE');
 assert.equal(photoSelectionError([file('empty.jpg','image/jpeg',0)],0,limits),'CHAT_MEDIA_FILE_SIZE');
 assert.equal(photoSelectionError([file('document.svg','image/svg+xml')],0,limits),'CHAT_MEDIA_FILE_TYPE');
 assert.equal(photoSelectionError([file()],0,{...limits,enabled:false}),'CHAT_MEDIA_DISABLED');
});
test('private photo states are translated in all six supported languages',()=>{
 const keys:DirectChatKey[]=['photoLimits','photoRetry','photoRemove','photoReady','photoUploading','photoPreparing','photoPreparationFailed','photoQueued','photoUploadFailed','photoFileType','photoFileSize','photoFileLimit','photoQuota','photoLoading','photoChooseHome','photoSaving','photoSavedHome','photoSaveFailed','photoDismiss','photoDelete','photoDeleteConfirm','photoKeep','photoDeleting','photoDeleteFailed','photoDeleted'];
 for(const language of ['de','en','es','pt','it','fr'])for(const key of keys)assert.ok(directChatText(language,key).trim(),language+':'+key);
 assert.equal(directChatText('unsupported','photoRetry'),directChatText('de','photoRetry'));
});
