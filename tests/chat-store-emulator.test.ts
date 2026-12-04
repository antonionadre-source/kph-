import test from 'node:test';
import assert from 'node:assert/strict';
import {Firestore} from 'firebase-admin/firestore';
import {createChatStore,CHAT_COLLECTIONS as C,chatMessagesPath} from '../server/chat-store.ts';
import {createChatService} from '../server/chat-service.ts';
const local=/^(?:127\.0\.0\.1|localhost):\d{2,5}$/.test(process.env.FIRESTORE_EMULATOR_HOST||'');
const options={skip:!local?'Requires the isolated local Firestore emulator.':false};
test('real Firestore transactions: migration, concurrent idempotency, atomic email enqueue, unread races and quota',options,async()=>{
  const stamp=Date.now(),db=new Firestore({projectId:'demo-kraken-chat-phase1',databaseId:`chat-test-backend-${stamp}`,host:process.env.FIRESTORE_EMULATOR_HOST,ssl:false,credentials:{client_email:'demo@example.test',private_key:'unused-emulator-only'}});
  const uid=`backend-a-${stamp}`,otherUid=`backend-b-${stamp}`,ownerUid=`backend-owner-${stamp}`,bookingId=`backend-booking-${stamp}`;
  const a={uid,email:'backend-a@example.test',name:'TEST Backend A',verified:true,admin:false,locale:'de'},owner={uid:ownerUid,email:'test-owner@example.test',name:'TEST Backend Owner',verified:true,admin:true,locale:'es'};
  let time=Date.parse('2026-12-03T10:00:00Z');const store=createChatStore(db),service=createChatService({store,mode:'test',clock:()=>time});
  try{
    await db.collection('kraken_bookings').doc(bookingId).set({bookingId,ownerUid:uid,mode:'test'});
    const original={id:`legacy-${stamp}`,bookingId,ownerUid:uid,author:'customer',text:'Original TEST message',createdAt:'2026-11-01T10:00:00.000Z',locale:'de'};
    await db.collection('kraken_dashboard_messages').doc(original.id).set(original);
    await Promise.all([service.load(a),service.load(a)]);
    const history=await service.load(a);assert.equal(history.messages.length,1);assert.equal(history.messages[0].legacyMessageId,original.id);assert.deepEqual((await db.collection('kraken_dashboard_messages').doc(original.id).get()).data(),original);
    const payload={conversationId:uid,text:'New TEST message',bookingId};
    const replies=await Promise.all([service.send(a,'same-network-intent',payload),service.send(a,'same-network-intent',payload)]);assert.deepEqual(replies[0],replies[1]);
    const messages=await db.collection(chatMessagesPath(uid)).get();assert.equal(messages.size,2);
    const jobs=await db.collection(C.email).where('conversationId','==',uid).get();assert.equal(jobs.size,1);assert.equal(jobs.docs[0].data().sequence,replies[0].sequence);
    await assert.rejects(service.send({...a,uid:otherUid},'forged-other-owner',{conversationId:uid,text:'Forbidden'}),{code:'NOT_FOUND'});
    const first=await service.send(owner,'owner-first-test',{conversationId:uid,text:'First reply'}),second=await service.send(owner,'owner-second-test',{conversationId:uid,text:'Second reply'});
    assert.equal((await service.markRead(a,'read-old-response',{conversationId:uid,sequence:first.sequence})).unreadCustomer,1);
    assert.equal((await service.markRead(a,'read-new-response',{conversationId:uid,sequence:second.sequence})).unreadCustomer,0);
    for(let index=1;index<20;index++)await service.send(a,`quota-message-${index}`,{conversationId:uid,text:`TEST quota ${index}`});
    const before=(await db.collection(chatMessagesPath(uid)).get()).size;
    await assert.rejects(service.send(a,'quota-twenty-one',{conversationId:uid,text:'Reject number21'}),{code:'CHAT_RATE_LIMIT'});
    assert.equal((await db.collection(chatMessagesPath(uid)).get()).size,before);
    time+=60000;await service.send(a,'quota-window-reset',{conversationId:uid,text:'Allowed after minute'});
    assert.equal((await service.load(a)).messages.at(-1)?.text,'Allowed after minute');
  }finally{
    // Every write above is in the demo emulator. Keep the fixture available for review.
    await db.terminate();
  }
});
test('chat Firestore adapter refuses a real project even when an emulator host is configured',()=>{
  assert.throws(()=>createChatStore({projectId:'vivid-kite-477020-h6'} as any),{code:'CHAT_TEST_ONLY'});
});
