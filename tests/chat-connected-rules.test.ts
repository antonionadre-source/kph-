import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,setDoc,updateDoc,deleteDoc,collection,getDocs,query,orderBy,limit,terminate,setLogLevel} from 'firebase/firestore';

const emulator=process.env.KRAKEN_CHAT_CONNECTED_RULES_EMULATOR_HOST;
const local=Boolean(emulator&&/^(127\.0\.0\.1|localhost):\d+$/.test(emulator));
const options={skip:!local?'Requires local emulator with firestore.chat-connected-test.rules.':false};
const projectId='demo-kraken-chat-connected-rules',stamp=Date.now(),clientUid='test-client-'+stamp,otherUid='other-test-'+stamp;
const identities={client:{sub:clientUid,email:'antonionadre2+kraken-chat-test@gmail.com',email_verified:true},owner:{sub:'test-owner-'+stamp,email:'antonionadre2@gmail.com',email_verified:true}};
function principal(claims:any){
  assert.ok(local);const app=initializeApp({projectId,apiKey:'demo-local-only'},'connected-test-'+Math.random()),db=getFirestore(app);
  const[host,port]=emulator!.split(':');connectFirestoreEmulator(db,host,Number(port),claims?{mockUserToken:claims}:{});
  return{db,close:async()=>{await terminate(db);await deleteApp(app);}};
}
async function seed(path:string,data:Record<string,string|boolean|number>){
  assert.ok(local);const fields=Object.fromEntries(Object.entries(data).map(([key,value])=>[key,typeof value==='string'?{stringValue:value}:typeof value==='boolean'?{booleanValue:value}:{integerValue:String(value)}]));
  const response=await fetch(`http://${emulator}/v1/projects/${projectId}/databases/(default)/documents/${path}`,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields})});assert.equal(response.status,200,await response.text());
}
const denied=(promise:Promise<unknown>)=>assert.rejects(promise,(error:any)=>error.code==='permission-denied');
if(local)setLogLevel('silent');
test('connected TEST rules allow only verified explicit identities and reserve the inbox for the approved owner',options,async()=>{
  const client=principal(identities.client),owner=principal(identities.owner),unverified=principal({...identities.client,email_verified:false}),unknown=principal({...identities.client,email:'unknown@example.test',admin:true}),oldKai=principal({sub:'old-kai',email:'kai@krakenpfm.ch',email_verified:true,admin:true}),oldAnotherstar=principal({sub:'old-anotherstar',email:'antonio.nadre@anotherstar.com',email_verified:true,admin:true}),aliasAdmin=principal({...identities.client,admin:true}),anonymous=principal(null);
  try{
    for(const uid of[clientUid,otherUid]){
      await seed('kraken_chat_conversations/'+uid,{id:uid,ownerUid:uid,name:'Synthetic TEST',updatedAt:'2026-12-03T12:00:00Z'});
      await seed(`kraken_chat_conversations/${uid}/messages/message-test`,{id:'message-test',ownerUid:uid,text:'Private TEST',sequence:1});
    }
    assert.ok((await getDoc(doc(client.db,'kraken_chat_conversations',clientUid))).exists());
    assert.equal((await getDocs(query(collection(client.db,'kraken_chat_conversations',clientUid,'messages'),orderBy('sequence','desc'),limit(50)))).size,1);
    await denied(getDoc(doc(client.db,'kraken_chat_conversations',otherUid)));
    await denied(getDocs(collection(client.db,'kraken_chat_conversations',otherUid,'messages')));
    await denied(getDocs(collection(client.db,'kraken_chat_conversations')));
    assert.ok((await getDoc(doc(owner.db,'kraken_chat_conversations',otherUid))).exists());
    assert.ok((await getDocs(collection(owner.db,'kraken_chat_conversations'))).size>=2);
    for(const blocked of[unverified,unknown,oldKai,oldAnotherstar,anonymous]){
      await denied(getDoc(doc(blocked.db,'kraken_chat_conversations',clientUid)));
      await denied(getDoc(doc(blocked.db,'kraken_chat_conversations',clientUid,'messages','message-test')));
    }
    await denied(getDoc(doc(aliasAdmin.db,'kraken_chat_conversations',otherUid)));
    await denied(getDocs(collection(aliasAdmin.db,'kraken_chat_conversations')));
  }finally{await Promise.all([client,owner,unverified,unknown,oldKai,oldAnotherstar,aliasAdmin,anonymous].map(person=>person.close()));}
});
test('connected TEST rules prohibit every browser mutation and all private collections, including for the owner',options,async()=>{
  const client=principal(identities.client),owner=principal(identities.owner);
  try{
    await seed('kraken_chat_conversations/'+clientUid,{id:clientUid,ownerUid:clientUid,name:'Synthetic TEST'});
    await seed(`kraken_chat_conversations/${clientUid}/messages/message-test`,{ownerUid:clientUid,text:'Private TEST'});
    for(const person of[client,owner]){
      await denied(setDoc(doc(person.db,'kraken_chat_conversations','browser-created'),{ownerUid:clientUid}));
      await denied(updateDoc(doc(person.db,'kraken_chat_conversations',clientUid),{unreadAdmin:0}));
      await denied(setDoc(doc(person.db,'kraken_chat_conversations',clientUid,'messages','forged'),{author:'admin',ownerUid:clientUid,text:'Forged'}));
      await denied(updateDoc(doc(person.db,'kraken_chat_conversations',clientUid,'messages','message-test'),{text:'Edited'}));
      await denied(deleteDoc(doc(person.db,'kraken_chat_conversations',clientUid,'messages','message-test')));
      for(const name of['kraken_chat_private','kraken_chat_audit','kraken_chat_email_jobs','kraken_chat_email_control','kraken_chat_reply_routes','kraken_chat_operations','kraken_chat_rates','kraken_chat_settings','kraken_bookings','kraken_dashboard_profiles']){
        await seed(name+'/private-test',{secret:'SYNTHETIC ONLY'});
        await denied(getDoc(doc(person.db,name,'private-test')));
        await denied(setDoc(doc(person.db,name,'forged'),{text:'Forbidden'}));
      }
    }
  }finally{await Promise.all([client.close(),owner.close()]);}
});
