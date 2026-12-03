import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,setDoc,updateDoc,deleteDoc,collection,getDocs,query,orderBy,limit,onSnapshot,terminate,setLogLevel} from 'firebase/firestore';
const host=process.env.FIRESTORE_EMULATOR_HOST;
const local=Boolean(host&&/^(127\.0\.0\.1|localhost):[0-9]+$/.test(host));
const options={skip:!local?'Requires the isolated local Firestore emulator.':false};
const projectId='demo-kraken-chat-phase1',stamp=Date.now(),a=`chat-rules-a-${stamp}`,b=`chat-rules-b-${stamp}`;
function client(uid:string,email:string,extra:Record<string,unknown>={}){
  assert.ok(local);const app=initializeApp({projectId,apiKey:'demo-only'},`chat-rules-${uid}-${Math.random()}`),db=getFirestore(app);
  const [hostname,port]=host!.split(':');connectFirestoreEmulator(db,hostname,Number(port),{mockUserToken:{sub:uid,email,email_verified:true,...extra}});
  return{db,close:async()=>{await terminate(db);await deleteApp(app);}};
}
async function seed(path:string,data:Record<string,string|number|boolean>){
  assert.ok(local);const fields=Object.fromEntries(Object.entries(data).map(([key,value])=>[key,typeof value==='string'?{stringValue:value}:typeof value==='boolean'?{booleanValue:value}:{integerValue:String(value)}]));
  const response=await fetch(`http://${host}/v1/projects/${projectId}/databases/(default)/documents/${path}`,{method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({fields})});
  assert.equal(response.status,200,await response.text());
}
const denied=(work:Promise<unknown>)=>assert.rejects(work,(error:any)=>error.code==='permission-denied');
if(local)setLogLevel('silent');
test('chat rules: own read, other account/API-independent access denied, verified admin inbox, no browser writes',options,async()=>{
  const one=client(a,'a@example.test'),two=client(b,'b@example.test'),admin=client('chat-admin-rules','antonionadre2@gmail.com'),unverified=client(a,'a@example.test',{email_verified:false}),spoof=client('fake-admin','someone@example.test',{admin:false});
  try{
    for(const uid of[a,b]){
      await seed(`kraken_chat_conversations/${uid}`,{id:uid,ownerUid:uid,name:uid,updatedAt:'2026-12-03T10:00:00.000Z',isTest:true});
      await seed(`kraken_chat_conversations/${uid}/messages/m_000000000001`,{id:'m_000000000001',ownerUid:uid,conversationId:uid,text:'Private TEST message',sequence:1});
    }
    assert.ok((await getDoc(doc(one.db,'kraken_chat_conversations',a))).exists());
    assert.equal((await getDocs(query(collection(one.db,'kraken_chat_conversations',a,'messages'),orderBy('sequence','desc'),limit(50)))).size,1);
    await denied(getDoc(doc(two.db,'kraken_chat_conversations',a)));
    await denied(getDoc(doc(two.db,'kraken_chat_conversations',a,'messages','m_000000000001')));
    await denied(getDocs(collection(two.db,'kraken_chat_conversations',a,'messages')));
    await denied(getDocs(collection(one.db,'kraken_chat_conversations')));
    await denied(getDoc(doc(unverified.db,'kraken_chat_conversations',a)));
    await denied(getDoc(doc(spoof.db,'kraken_chat_conversations',a)));
    assert.ok((await getDoc(doc(admin.db,'kraken_chat_conversations',a))).exists());
    assert.ok((await getDocs(query(collection(admin.db,'kraken_chat_conversations'),orderBy('updatedAt','desc'),limit(100)))).size>=2);
    for(const person of[one,admin]){
      const ref=doc(person.db,'kraken_chat_conversations',a,'messages','browser-forgery');
      await denied(setDoc(ref,{ownerUid:a,author:'admin',text:'Forgery'}));
      await denied(updateDoc(doc(person.db,'kraken_chat_conversations',a),{unreadAdmin:0}));
      await denied(deleteDoc(doc(person.db,'kraken_chat_conversations',a,'messages','m_000000000001')));
      for(const name of['kraken_chat_private','kraken_chat_audit','kraken_chat_email_jobs','kraken_chat_reply_routes','kraken_chat_operations','kraken_chat_rates','kraken_chat_settings'])await denied(getDoc(doc(person.db,name,a)));
    }
  }finally{await Promise.all([one,two,admin,unverified,spoof].map(person=>person.close()));}
});
test('real Firestore listener observes a server-written TEST message within two seconds',options,async()=>{
  const uid=`chat-latency-${stamp}`,person=client(uid,'latency@example.test');
  await seed(`kraken_chat_conversations/${uid}`,{ownerUid:uid,isTest:true,updatedAt:'2026-12-03T10:00:00.000Z'});
  let stop=()=>{};let timer:ReturnType<typeof setTimeout>;let start=0;
  try{
    const observed=new Promise<number>((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error('Listener exceeded two seconds')),10000);
      stop=onSnapshot(collection(person.db,'kraken_chat_conversations',uid,'messages'),snapshot=>{
        if(snapshot.docs.some(row=>row.id==='test-latency'))resolve(performance.now()-start);
        else if(!start){start=performance.now();void seed(`kraken_chat_conversations/${uid}/messages/test-latency`,{ownerUid:uid,text:'TEST live',sequence:1}).catch(reject);}
      },reject);
    });
    const latency=await observed;assert.ok(latency<2000,`Listener latency: ${latency} ms`);console.log(`TEST Firestore listener: ${Math.round(latency)} ms`);
  }finally{clearTimeout(timer!);stop();await person.close();}
});
