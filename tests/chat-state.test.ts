import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeChatConversations,mergeChatMessages} from '../src/chat/state.ts';
import type {ChatConversation,ChatMessage} from '../src/chat/types';
import {parseChatCache} from '../src/chat/cache.ts';
const conversation=(overrides:Partial<ChatConversation>={}):ChatConversation=>({id:'chat-client-a',ownerUid:'chat-client-a',name:'Anna TEST',locale:'de',lastText:'new message',updatedAt:'2026-12-03T10:00:00Z',lastSequence:4,customerReadSequence:2,adminReadSequence:3,unreadCustomer:1,unreadAdmin:1,needsReply:true,isTest:true,...overrides});
const message=(sequence:number):ChatMessage=>({id:'m_'+sequence,conversationId:'chat-client-a',ownerUid:'chat-client-a',author:sequence%2?'admin':'customer',text:'Message '+sequence,bookingId:null,createdAt:'2026-12-03T10:00:00Z',sequence,channel:'Web',locale:'de',isTest:true});
test('late read or send response cannot rewind newer live message or clear its unread badge',()=>{
 const latest=conversation();const stale=conversation({lastSequence:3,lastText:'older message',adminReadSequence:3,unreadAdmin:0,updatedAt:'2026-12-03T09:59:00Z'});
 const [result]=mergeChatConversations([latest],[stale]);assert.equal(result.lastSequence,4);assert.equal(result.lastText,'new message');assert.equal(result.unreadAdmin,1);assert.equal(result,latest);
});
test('equal-sequence replies preserve highest read cursors and cannot resurrect old unread badges',()=>{
 const read=conversation({customerReadSequence:4,adminReadSequence:4,unreadCustomer:0,unreadAdmin:0});
 const stale=conversation();const [result]=mergeChatConversations([read],[stale]);assert.equal(result.customerReadSequence,4);assert.equal(result.adminReadSequence,4);assert.equal(result.unreadCustomer,0);assert.equal(result.unreadAdmin,0);
});
test('read timestamps stay bound to their highest cursor when HTTP and live snapshots race',()=>{
 const current=conversation({customerReadSequence:4,customerReadAt:'2026-12-03T10:04:00Z',adminReadSequence:4,adminReadAt:'2026-12-03T10:05:00Z',unreadCustomer:0,unreadAdmin:0});
 const stale=conversation({customerReadSequence:2,customerReadAt:'2026-12-03T11:00:00Z',adminReadSequence:3,adminReadAt:'2026-12-03T11:00:00Z'});
 const [merged]=mergeChatConversations([current],[stale]);
 assert.equal(merged.customerReadSequence,4);assert.equal(merged.customerReadAt,current.customerReadAt);assert.equal(merged.adminReadAt,current.adminReadAt);
 const oldWithoutTimes=conversation({customerReadSequence:4,adminReadSequence:4});
 assert.equal(mergeChatConversations([current],[oldWithoutTimes])[0].customerReadAt,current.customerReadAt);
 const advance=conversation({customerReadSequence:4,adminReadSequence:4});
 assert.equal(mergeChatConversations([stale],[advance])[0].customerReadAt,undefined,'An unknown new read time must not be borrowed from an older cursor');
});
test('late initial HTTP response cannot erase a newer realtime message',()=>{
 const realtime=[message(1),message(2),message(3),message(4)];const staleHttp=[message(1),message(2),message(3)];assert.deepEqual(mergeChatMessages(realtime,staleHttp).map(row=>row.sequence),[1,2,3,4]);
});
test('paginated history survives the next bounded listener snapshot and never duplicates messages',()=>{
 const paginated=Array.from({length:90},(_,index)=>message(index+1));const bounded=Array.from({length:50},(_,index)=>message(index+42));
 const result=mergeChatMessages(paginated,bounded);assert.equal(result.length,91);assert.equal(result[0].sequence,1);assert.equal(result.at(-1)?.sequence,91);assert.equal(new Set(result.map(row=>row.id)).size,result.length);
});
test('offline cache rejects another owner, malformed dates and future or expired timestamps',()=>{
 const value={uid:'chat-client-a',admin:false,createdAt:1000,conversations:[conversation()],messages:[message(1)]};
 assert.ok(parseChatCache(JSON.stringify(value),'chat-client-a',false,2000));
 for(const changed of [{...value,uid:'chat-client-b'},{...value,admin:true},{...value,createdAt:3000},{...value,createdAt:'1000'},{...value,messages:[{...message(1),ownerUid:'chat-client-b'}]},{...value,messages:[{...message(1),createdAt:'invalid'}]},{...value,conversations:[{...conversation(),unreadAdmin:-1}]}])assert.equal(parseChatCache(JSON.stringify(changed),'chat-client-a',false,2000),null);
 assert.equal(parseChatCache(JSON.stringify(value),'chat-client-a',false,43202000),null);
});
