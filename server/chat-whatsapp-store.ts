import type {Firestore} from 'firebase-admin/firestore';
import {assertChatCloudTestDatabase,type ChatCloudTestServerConfig} from './chat-test-config.ts';
import {CHAT_WHATSAPP_JOBS,type ChatWhatsAppJob,type ChatWhatsAppStore,type ChatWhatsAppTransaction} from './chat-whatsapp.ts';

/** These indexes are for the isolated TEST database, never the production database. */
export const CHAT_WHATSAPP_TEST_INDEXES=[
  {collectionGroup:CHAT_WHATSAPP_JOBS,queryScope:'COLLECTION',fields:[{fieldPath:'status',order:'ASCENDING'},{fieldPath:'dueAt',order:'ASCENDING'}]},
  {collectionGroup:CHAT_WHATSAPP_JOBS,queryScope:'COLLECTION',fields:[{fieldPath:'status',order:'ASCENDING'},{fieldPath:'claimedAt',order:'ASCENDING'}]},
] as const;
export function createChatWhatsAppStore(db:Firestore,config:ChatCloudTestServerConfig):ChatWhatsAppStore {
  assertChatCloudTestDatabase(config,db as any);
  const query=async(field:'dueAt'|'claimedAt',status:'queued'|'processing',before:number,limit:number)=>{
    const rows=await db.collection(CHAT_WHATSAPP_JOBS).where('status','==',status).where(field,'<=',before).orderBy(field).limit(limit).get();
    return rows.docs.map(row=>row.data() as ChatWhatsAppJob);
  };
  return{
    due:(now,limit)=>query('dueAt','queued',now,limit),
    stale:(before,limit)=>query('claimedAt','processing',before,limit),
    async transact<T>(work:(tx:ChatWhatsAppTransaction)=>Promise<T>){
      return db.runTransaction(async native=>{
        const writes:Array<{collection:string;id:string;value:any}>=[];
        const result=await work({get:async(collection,id)=>(await native.get(db.collection(collection).doc(id))).data()||null,set:(collection,id,value)=>{writes.push({collection,id,value:JSON.parse(JSON.stringify(value))});}});
        for(const row of writes)native.set(db.collection(row.collection).doc(row.id),row.value);
        return result;
      });
    },
  };
}
