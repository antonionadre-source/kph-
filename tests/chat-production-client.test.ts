import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatClient} from '../src/chat/client.ts';
import {readChatCloudTestBrowserConfig} from '../src/chat/test-config.ts';
import {readChatProductionBrowserConfig,matchingChatCapability,KRAKEN_PRODUCTION_CHAT_DATABASE,KRAKEN_PRODUCTION_CHAT_ORIGIN,KRAKEN_PRODUCTION_FIREBASE_PROJECT} from '../src/chat/production-config.ts';
import {chatCachePrefix,parseChatCache} from '../src/chat/cache.ts';

const firebase={apiKey:'AIza'+'x'.repeat(35),appId:'1:123456789:web:synthetic123',authDomain:KRAKEN_PRODUCTION_FIREBASE_PROJECT+'.firebaseapp.com',projectId:KRAKEN_PRODUCTION_FIREBASE_PROJECT,firestoreDatabaseId:KRAKEN_PRODUCTION_CHAT_DATABASE};
const env={VITE_KRAKEN_CHAT_PRODUCTION_ENABLED:'true'};
const config=()=>readChatProductionBrowserConfig(env,KRAKEN_PRODUCTION_CHAT_ORIGIN,firebase)!;
const uid='production-customer';
const message=(isTest=false)=>({id:'message-1',conversationId:uid,ownerUid:uid,author:'customer',text:'A real service question.',bookingId:null,createdAt:'2026-12-04T12:00:00Z',sequence:1,channel:'Web',locale:'es',isTest});
const conversation=(isTest=false)=>({id:uid,ownerUid:uid,name:'Customer',locale:'es',lastText:'A real service question.',updatedAt:'2026-12-04T12:00:00Z',lastSequence:1,customerReadSequence:0,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1,needsReply:true,isTest});
const options=()=>({uid,identity:()=>({uid,getIdToken:async()=>'synthetic-private-token'}),origin:KRAKEN_PRODUCTION_CHAT_ORIGIN,databaseId:KRAKEN_PRODUCTION_CHAT_DATABASE,app:{options:firebase} as any,connectedProduction:config()});
const state=(isTest=false)=>({conversations:[conversation(isTest)],messages:[message(isTest)],settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:true},hasMore:false,nextBefore:null});

test('production chat is opt-in and matches the existing Auth project, named database and canonical origin',()=>{
  assert.equal(readChatProductionBrowserConfig({},KRAKEN_PRODUCTION_CHAT_ORIGIN,firebase),null);
  const value=config();
  assert.equal(value.environment,'production');assert.equal(value.databaseId,KRAKEN_PRODUCTION_CHAT_DATABASE);
  assert.equal(matchingChatCapability(value,{...value,firebase:undefined}),true);
  for(const override of[{environment:'connected-test'},{projectId:'kraken-chat-test'},{databaseId:'(default)'},{origin:'https://another.example'},{enabled:false}])assert.equal(matchingChatCapability(value,{...value,...override}),false);
  assert.equal(readChatCloudTestBrowserConfig({},KRAKEN_PRODUCTION_CHAT_ORIGIN),null);
});
test('production browser configuration rejects test flags, projects, databases, credentials in URLs and preview origins',()=>{
  assert.throws(()=>readChatProductionBrowserConfig({...env,VITE_KRAKEN_CHAT_TEST_ENABLED:'true'},KRAKEN_PRODUCTION_CHAT_ORIGIN,firebase));
  for(const origin of['http://krakenpfm.ch','https://user:secret@krakenpfm.ch','https://krakenpfm.ch/path','https://krakenpfm.ch?query=1','https://kpfm-chat-test-20261203.vercel.app'])assert.throws(()=>readChatProductionBrowserConfig(env,origin,firebase));
  for(const override of[{projectId:'kraken-chat-test'},{firestoreDatabaseId:'(default)'},{authDomain:'unexpected.example'},{apiKey:'private-key'}])assert.throws(()=>readChatProductionBrowserConfig(env,KRAKEN_PRODUCTION_CHAT_ORIGIN,{...firebase,...override}));
});
test('production client refuses emulator/mock identities, mismatched Auth configuration and combined TEST capabilities',()=>{
  assert.doesNotThrow(()=>createChatClient(options()));
  assert.equal(createChatClient(options()).isTest,false);
  for(const override of[{origin:'https://preview.example'},{databaseId:'(default)'},{emulatorHost:'127.0.0.1:8189'},{mockUserToken:{sub:uid}},{app:{options:{...firebase,projectId:'kraken-chat-test'}}},{app:{options:{...firebase,apiKey:'different-public-api-key'}}},{connectedTest:{enabled:true}}])assert.throws(()=>createChatClient({...options(),...override} as any));
});
test('production records are accepted and TEST records never reach load, send or read results',async()=>{
  const client=createChatClient({...options(),fetcher:async()=>Response.json({data:state()})});
  const result=await client.load();assert.equal(result.messages.length,1);assert.equal(result.messages[0].isTest,false);assert.equal(result.conversations[0].isTest,false);
  const mixed=createChatClient({...options(),fetcher:async()=>Response.json({data:{...state(),messages:[message(),{...message(true),id:'test-message'}],conversations:[conversation(),{...conversation(true),id:'other',ownerUid:'other'}]}})});
  assert.equal((await mixed.load()).messages.length,1);assert.equal((await mixed.load()).conversations.length,1);
  for(const response of[message(true),conversation(true)]){
    const closed=createChatClient({...options(),fetcher:async url=>Response.json(String(url).endsWith('/config')?{}:{data:response})});
    if('author'in response)await assert.rejects(closed.send({conversationId:uid,text:'Question',locale:'es'},'synthetic-key'),{code:'INVALID_SERVER_DATA'});
    else await assert.rejects(closed.read(uid,1),{code:'INVALID_SERVER_DATA'});
  }
});
test('production and TEST caches are separate and each rejects the other environment records',()=>{
  const now=2000,cache=(isTest:boolean)=>JSON.stringify({uid,admin:false,createdAt:1000,messages:[message(isTest)],conversations:[conversation(isTest)]});
  assert.notEqual(chatCachePrefix(false),chatCachePrefix(true));
  assert.ok(parseChatCache(cache(false),uid,false,now,false));
  assert.equal(parseChatCache(cache(true),uid,false,now,false),null);
  assert.equal(parseChatCache(cache(false),uid,false,now),null);
  assert.ok(parseChatCache(cache(true),uid,false,now));
});
