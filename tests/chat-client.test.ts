import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatClient,ChatClientError,validChatConversation,validChatMessage} from '../src/chat/client.ts';
import {chatText,chatCopyLanguages,chatCopyKeys} from '../src/chat/copy.ts';
const options=()=>({uid:'chat-client-a',identity:()=>({uid:'chat-client-a',getIdToken:async()=>'local-test-token'}),origin:'http://127.0.0.1:4140',app:{options:{projectId:'demo-kraken-chat-phase1'}} as any});
const fixtureMessage={id:'message-1',conversationId:'chat-client-a',ownerUid:'chat-client-a',author:'customer',text:'Please confirm the appointment.',bookingId:'test-booking-a',createdAt:'2026-12-03T10:00:00Z',sequence:1,channel:'Web',locale:'en',isTest:true};

test('TEST chat refuses production origins, projects, credential-bearing URLs and remote emulators',()=>{
 for(const override of [{origin:'https://krakenpfm.ch'},{origin:'http://example.com'},{origin:'http://user:password@127.0.0.1:4140'},{app:{options:{projectId:'vivid-kite-477020-h6'}} as any},{emulatorHost:'firestore.googleapis.com:443'},{emulatorHost:'127.0.0.1:99999'}])assert.throws(()=>createChatClient({...options(),...override}),/CHAT_TEST_ENVIRONMENT_REQUIRED/);
});
test('all customer chat text is present in six languages and unknown languages fall back to German',()=>{
 assert.equal(chatCopyLanguages.length,6);
 for(const locale of chatCopyLanguages)for(const key of chatCopyKeys){const result=chatText(locale,key,{time:'15 min',count:3});assert.ok(result.trim(),`${locale}:${key}`);assert.doesNotMatch(result,/\{time\}|\{count\}/);}
 for(const key of chatCopyKeys)assert.equal(chatText('unknown',key),chatText('de',key));
 assert.match(chatText('de','caution'),/Bitte keine/);assert.equal(chatText('de-CH','you'),'Sie');
});
test('same-origin send carries an idempotency key, session and private fetch policy',async()=>{
 const calls:{input:string;init:RequestInit}[]=[];
 const client=createChatClient({...options(),fetcher:async(input,init)=>{calls.push({input:String(input),init:init!});return Response.json(String(input).endsWith('/config')?{}:{data:fixtureMessage});}});
 const input={conversationId:'chat-client-a',text:'Please confirm the appointment.',bookingId:'test-booking-a',locale:'en' as const};
 await client.send(input,'retry-stable-idempotency-key');await client.send(input,'retry-stable-idempotency-key');
 assert.equal(calls.length,4);
 for(const call of calls.filter(row=>row.input.endsWith('/messages'))){assert.equal(call.input,'http://127.0.0.1:4140/api/kraken-dashboard/chat/messages');assert.equal(call.init.cache,'no-store');assert.equal(call.init.redirect,'error');assert.equal(call.init.credentials,'same-origin');assert.equal((call.init.headers as any).Authorization,'Bearer local-test-token');assert.equal((call.init.headers as any)['Idempotency-Key'],'retry-stable-idempotency-key');assert.deepEqual(JSON.parse(call.init.body as string),input);}
});
test('malformed realtime documents cannot crash or spoof the inbox',()=>{
 const valid={id:'chat-client-a',ownerUid:'chat-client-a',name:'Anna TEST',locale:'de',lastText:'Hello',updatedAt:'2026-12-03T10:00:00Z',lastSequence:1,customerReadSequence:0,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1,needsReply:true,isTest:true};
 assert.equal(validChatConversation(valid),true);assert.equal(validChatMessage(fixtureMessage),true);
 for(const override of [{name:undefined},{unreadAdmin:-1},{id:'other'},{updatedAt:'invalid'},{isTest:false},{lastSequence:NaN}])assert.equal(validChatConversation({...valid,...override}),false);
 for(const override of [{author:'owner'},{ownerUid:'other'},{sequence:0},{createdAt:'invalid'},{channel:'HTML'},{text:null}])assert.equal(validChatMessage({...fixtureMessage,...override}),false);
});
test('optional Direct metadata preserves older records and rejects forged quote or read metadata',()=>{
 const conversation={id:'chat-client-a',ownerUid:'chat-client-a',name:'Anna TEST',locale:'de',lastText:'Hello',updatedAt:'2026-12-03T10:00:00Z',lastSequence:1,customerReadSequence:0,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1,needsReply:true,isTest:true};
 assert.equal(validChatConversation({...conversation,lastAuthor:'admin',customerReadAt:'2026-12-03T10:00:01Z'}),true);
 for(const change of[{lastAuthor:'owner'},{customerReadAt:'invalid'},{adminReadAt:42}])assert.equal(validChatConversation({...conversation,...change}),false);
 const replyTo={id:'message-0',text:'Quoted text',author:'admin',channel:'E-Mail'};
 assert.equal(validChatMessage({...fixtureMessage,replyTo}),true);
 for(const change of[{id:'../private'},{text:'x'.repeat(241)},{author:'owner'},{channel:'SMS'},{email:'untrusted@example.test'}])assert.equal(validChatMessage({...fixtureMessage,replyTo:{...replyTo,...change}}),false);
});
test('a malformed read acknowledgement cannot inject invalid timestamps into the visible conversation',async()=>{
 const fixture={id:'chat-client-a',ownerUid:'chat-client-a',name:'Anna TEST',locale:'de',lastText:'Hello',updatedAt:'2026-12-03T10:00:00Z',lastSequence:1,customerReadSequence:1,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1,needsReply:true,isTest:true};
 for(const change of[{customerReadAt:'not-a-date'},{id:'other-account',ownerUid:'other-account'}]){
  const client=createChatClient({...options(),fetcher:async url=>Response.json(String(url).endsWith('/config')?{}:{data:{...fixture,...change}})});
  await assert.rejects(client.read(fixture.id,1),(error:ChatClientError)=>error.code==='INVALID_SERVER_DATA');
 }
});
test('account switch during token resolution rejects before any request',async()=>{
 let current='chat-client-a',requests=0;
 const client=createChatClient({...options(),identity:()=>({uid:current,getIdToken:async()=>{current='chat-client-b';return'local-test-token';}}),fetcher:async()=>{requests++;return Response.json({data:{}});}});
 await assert.rejects(client.load(),(error:ChatClientError)=>error.code==='SESSION_CHANGED');assert.equal(requests,0);
});
test('account switch during a response never returns the previous account data',async()=>{
 let current='chat-client-a';
 const client=createChatClient({...options(),identity:()=>({uid:current,getIdToken:async()=>'local-test-token'}),fetcher:async()=>{current='chat-client-b';return Response.json({data:{secret:'should not render'}});}});
 await assert.rejects(client.load(),(error:ChatClientError)=>error.code==='SESSION_CHANGED');
});
test('account switch while the response body is decoding cannot return old private data',async()=>{
 let current='chat-client-a';
 const response={ok:true,status:200,json:async()=>{await Promise.resolve();current='chat-client-b';return{data:{secret:'PRIVATE A'}};}} as Response;
 const client=createChatClient({...options(),identity:()=>({uid:current,getIdToken:async()=>'local-test-token'}),fetcher:async()=>response});
 await assert.rejects(client.load(),(error:ChatClientError)=>error.code==='SESSION_CHANGED');
});
test('a failed capture prevents a mutation, and server errors expose only stable codes',async()=>{
 let calls=0;const client=createChatClient({...options(),fetcher:async()=>{calls++;return Response.json({}, {status:503});}});
 await assert.rejects(client.preferences(false),(error:ChatClientError)=>error.code==='CHAT_UNAVAILABLE');assert.equal(calls,1);
 const rate=createChatClient({...options(),fetcher:async()=>Response.json({error:{code:'CHAT_RATE_LIMIT',message:'PRIVATE CONTENT'}},{status:429})});
 await assert.rejects(rate.load(),(error:ChatClientError)=>error.code==='CHAT_RATE_LIMIT'&&!error.message.includes('PRIVATE CONTENT'));
});
