import crypto from 'node:crypto';
import {ChatWhatsAppError,isChatWhatsAppTestPolicy,isChatWhatsAppTestTransport,type ChatWhatsAppTestPolicy} from './chat-whatsapp-connected-policy.ts';

export const CHAT_WHATSAPP_JOBS='kraken_chat_whatsapp_jobs';
export const CHAT_WHATSAPP_CONTROL='kraken_chat_whatsapp_control';
export const CHAT_WHATSAPP_DISPATCHES='kraken_chat_whatsapp_dispatches';
export const CHAT_WHATSAPP_RECEIPTS='kraken_chat_whatsapp_receipts';
export const CHAT_WHATSAPP_DELAY_MS=10*60_000;
const CONVERSATIONS='kraken_chat_conversations',PRIVATE='kraken_chat_private';
const digest=(value:string)=>crypto.createHash('sha256').update(value).digest('hex');
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const validProviderId=(value:unknown):value is string=>typeof value==='string'&&/^wamid\.[A-Za-z0-9+/=_-]{1,500}$/.test(value);
export type ChatWhatsAppStatus='queued'|'processing'|'accepted'|'delivered'|'read'|'failed'|'cancelled'|'unknown';
export interface ChatWhatsAppJob {
  id:string;conversationId:string;messageId:string;sequence:number;createdAt:number;dueAt:number;isTest:true;
  status:ChatWhatsAppStatus;attempt?:number;claimId?:string;claimedAt?:number;finishedAt?:number;providerId?:string;reason?:string;
}
export interface ChatWhatsAppTransaction {get(collection:string,id:string):Promise<any|null>;set(collection:string,id:string,value:any):void}
export interface ChatWhatsAppStore {
  due(now:number,limit:number):Promise<ChatWhatsAppJob[]>;
  stale(before:number,limit:number):Promise<ChatWhatsAppJob[]>;
  transact<T>(work:(tx:ChatWhatsAppTransaction)=>Promise<T>):Promise<T>;
}
export interface ChatWhatsAppAlert {count:number;claimId:string}
export interface ChatWhatsAppTransport {send(alert:ChatWhatsAppAlert):Promise<{id:string}>}
export interface ChatWhatsAppSourceMessage {
  id:string;conversationId:string;ownerUid:string;author:'admin'|'customer'|'system';
  createdAt:string;sequence:number;isTest:true;legacyMessageId?:string;
}

/** Integrate only in the NEW message append transaction, never in history import or polling. */
export function whatsappNotificationJobForMessage(message:ChatWhatsAppSourceMessage,policy:ChatWhatsAppTestPolicy|null):ChatWhatsAppJob|null {
  if(!policy)return null;
  if(!isChatWhatsAppTestPolicy(policy))throw new ChatWhatsAppError('CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED');
  if(message.author!=='customer'||message.legacyMessageId)return null;
  const createdAt=Date.parse(message.createdAt);
  if(message.isTest!==true||!validId(message.id)||!validId(message.conversationId)||message.ownerUid!==message.conversationId||!Number.isSafeInteger(message.sequence)||message.sequence<1||!Number.isSafeInteger(createdAt))throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_MESSAGE',400);
  if(createdAt<policy.enabledAt)return null;
  return{id:digest(`chat-whatsapp-test-v1:${message.conversationId}:${message.id}`),conversationId:message.conversationId,messageId:message.id,sequence:message.sequence,createdAt,dueAt:createdAt+CHAT_WHATSAPP_DELAY_MS,isTest:true,status:'queued'};
}
/** A synchronous hook for the chat transaction; no network operation or backfill. */
export function enqueueChatWhatsAppNotification(tx:{create(collection:string,id:string,value:any):void},message:ChatWhatsAppSourceMessage,policy:ChatWhatsAppTestPolicy|null){
  const job=whatsappNotificationJobForMessage(message,policy);if(job)tx.create(CHAT_WHATSAPP_JOBS,job.id,job);return job;
}
export function verifyChatWhatsAppWebhook(raw:Buffer,signature:string,appSecret:string){
  if(!/^[a-f0-9]{32}$/i.test(appSecret))throw new ChatWhatsAppError('CHAT_WHATSAPP_SECRETS_REQUIRED');
  if(!Buffer.isBuffer(raw)||raw.length>256_000)throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_EVENT',400);
  if(!/^sha256=[a-f0-9]{64}$/.test(signature))throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_SIGNATURE',401);
  const expected=crypto.createHmac('sha256',appSecret).update(raw).digest('hex');
  if(!crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(signature.slice(7))))throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_SIGNATURE',401);
}
const receiptStatus=(value:any):'sent'|'delivered'|'read'|'failed'|null=>['sent','delivered','read','failed'].includes(value)?value:null;
function mergeReceipt(previous:any,next:any){
  if(!previous)return next;
  const rank:Record<string,number>={sent:1,failed:1,delivered:2,read:3};
  if((rank[previous.status]||0)>rank[next.status]||previous.status==='failed'&&next.status==='sent')return previous;
  if(previous.status===next.status&&previous.at>=next.at)return previous;
  return next;
}
const jobDelivery=(receipt:any):ChatWhatsAppStatus=>receipt?.status==='read'?'read':receipt?.status==='delivered'?'delivered':receipt?.status==='failed'?'failed':'accepted';

/** Independent outbox: existing email jobs and customer notification preferences are untouched. */
export function createChatWhatsAppService({policy,store,transport,verifyOwner,clock=Date.now}:{
  policy:ChatWhatsAppTestPolicy;store:ChatWhatsAppStore;transport:ChatWhatsAppTransport;
  verifyOwner:()=>Promise<boolean>;clock?:()=>number;
}){
  if(!isChatWhatsAppTestPolicy(policy)||!isChatWhatsAppTestTransport(policy,transport)||typeof verifyOwner!=='function')throw new ChatWhatsAppError('CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED');
  async function claim(candidates:ChatWhatsAppJob[]){
    return store.transact(async tx=>{
      const now=clock(),control=await tx.get(CHAT_WHATSAPP_CONTROL,'owner');
      if(control?.lastAttemptAt>now-CHAT_WHATSAPP_DELAY_MS)return null;
      const selected:ChatWhatsAppJob[]=[],cancelled:ChatWhatsAppJob[]=[];
      for(const candidate of candidates.slice(0,100)){
        if(!/^[a-f0-9]{64}$/.test(candidate.id))continue;
        const job=await tx.get(CHAT_WHATSAPP_JOBS,candidate.id) as ChatWhatsAppJob|null;
        if(!job||job.status!=='queued'||job.dueAt>now)continue;
        let valid=job.isTest===true&&job.id===candidate.id&&validId(job.conversationId)&&validId(job.messageId)&&Number.isSafeInteger(job.sequence)&&job.sequence>0&&Number.isSafeInteger(job.createdAt)&&job.createdAt>=policy.enabledAt&&job.createdAt<=now&&Number.isSafeInteger(job.dueAt)&&job.dueAt>=job.createdAt+CHAT_WHATSAPP_DELAY_MS;
        let alreadyRead=false;
        if(valid){
          const conversation=await tx.get(CONVERSATIONS,job.conversationId),contact=await tx.get(PRIVATE,job.conversationId);
          const message=await tx.get(`${CONVERSATIONS}/${job.conversationId}/messages`,job.messageId);
          valid=conversation?.isTest===true&&conversation.ownerUid===job.conversationId&&contact?.isTest===true&&contact.ownerUid===job.conversationId&&policy.allowedEmails.includes(contact.email)&&message?.isTest===true&&message.ownerUid===job.conversationId&&message.conversationId===job.conversationId&&message.id===job.messageId&&message.author==='customer'&&!message.legacyMessageId&&message.sequence===job.sequence&&Date.parse(message.createdAt)===job.createdAt;
          alreadyRead=Number(conversation?.adminReadSequence)>=job.sequence;
        }
        if(!valid||alreadyRead)cancelled.push({...job,status:'cancelled',finishedAt:now,reason:valid?'already_read':'invalid_test_scope'});
        else selected.push({...job,attempt:(job.attempt||0)+1});
      }
      for(const row of cancelled)tx.set(CHAT_WHATSAPP_JOBS,row.id,row);
      if(!selected.length)return null;
      const claimId=digest('whatsapp-owner:'+selected.map(row=>row.id).sort().join(':'));
      for(const row of selected)tx.set(CHAT_WHATSAPP_JOBS,row.id,{...row,status:'processing',claimId,claimedAt:now});
      tx.set(CHAT_WHATSAPP_CONTROL,'owner',{lastAttemptAt:now,claimId,isTest:true});
      tx.set(CHAT_WHATSAPP_DISPATCHES,claimId,{claimId,jobIds:selected.map(row=>row.id),status:'processing',createdAt:now,isTest:true});
      return{selected,claimId,now};
    });
  }
  async function abandonStale(){
    const stale=await store.stale(clock()-60_000,100);
    for(const candidate of stale){
      await store.transact(async tx=>{
        const job=await tx.get(CHAT_WHATSAPP_JOBS,candidate.id);
        if(job?.isTest===true&&job.status==='processing'&&job.claimedAt<=clock()-60_000)tx.set(CHAT_WHATSAPP_JOBS,candidate.id,{...job,status:'unknown',finishedAt:clock(),reason:'interrupted_dispatch_do_not_resend'});
      });
    }
  }
  return{
    mode:'connected-test-whatsapp' as const,
    async runDue(limit=100){
      if(!await verifyOwner())throw new ChatWhatsAppError('CHAT_WHATSAPP_OWNER_NOT_VERIFIED');
      await abandonStale();
      const candidates=await store.due(clock(),Number.isFinite(limit)?Math.max(1,Math.min(100,Math.floor(limit))):100),claimed=await claim(candidates);
      if(!claimed)return{accepted:0,unknown:0,mode:'connected-test-whatsapp' as const};
      const{selected,claimId,now}=claimed;
      let status:ChatWhatsAppStatus='accepted',providerId:string|undefined,reason:string|undefined;
      try{const result=await transport.send({count:selected.length,claimId});if(!validProviderId(result.id))throw new ChatWhatsAppError('CHAT_WHATSAPP_OUTCOME_UNKNOWN');providerId=result.id;}
      catch(error:any){
        status=error?.definitelyNotSent===true?error?.permanent===true?'failed':selected.every(row=>row.attempt!<2)?'queued':'failed':'unknown';
        reason=status==='unknown'?'outcome_unknown_do_not_resend':status==='queued'?'definitely_not_sent_retry':'provider_rejected';
      }
      await store.transact(async tx=>{
        const current=await Promise.all(selected.map(row=>tx.get(CHAT_WHATSAPP_JOBS,row.id)));
        const providerKey=providerId?digest(providerId):null;
        const receipt=providerKey?await tx.get(CHAT_WHATSAPP_RECEIPTS,providerKey):null;
        const finalStatus=status==='accepted'?jobDelivery(receipt):status;
        for(let i=0;i<selected.length;i++){
          const row=current[i];if(row?.claimId!==claimId||row.status!=='processing')continue;
          tx.set(CHAT_WHATSAPP_JOBS,row.id,{...row,status:finalStatus,...(status==='queued'?{dueAt:clock()+CHAT_WHATSAPP_DELAY_MS}:{finishedAt:clock()}),...(providerId?{providerId}:{}),...(reason?{reason}:{}),...(receipt?{deliveryStatus:receipt.status}:{})});
        }
        tx.set(CHAT_WHATSAPP_DISPATCHES,claimId,{claimId,jobIds:selected.map(row=>row.id),status:finalStatus,createdAt:now,finishedAt:clock(),isTest:true,...(providerId?{providerId}:{}),...(reason?{reason}:{})});
        if(providerKey)tx.set(CHAT_WHATSAPP_CONTROL,providerKey,{claimId,jobIds:selected.map(row=>row.id),providerId,isTest:true});
      });
      return{accepted:status==='accepted'?1:0,unknown:status==='unknown'?1:0,mode:'connected-test-whatsapp' as const};
    },
    async receive(raw:Buffer,signature:string,appSecret:string){
      verifyChatWhatsAppWebhook(raw,signature,appSecret);
      let event:any;try{event=JSON.parse(raw.toString('utf8'));}catch{throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_EVENT',400);}
      if(event?.object!=='whatsapp_business_account'||!Array.isArray(event.entry)||event.entry.length>1000)throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_EVENT',400);
      let applied=0,seen=0;
      for(const entry of event.entry){
        if(entry?.id!==policy.wabaId||!Array.isArray(entry.changes))continue;
        for(const change of entry.changes){
          const value=change?.value;if(change?.field!=='messages'||value?.messaging_product!=='whatsapp'||value?.metadata?.phone_number_id!==policy.phoneNumberId||!Array.isArray(value.statuses))continue;
          for(const row of value.statuses){
            if(++seen>1000)throw new ChatWhatsAppError('CHAT_WHATSAPP_INVALID_EVENT',400);
            const status=receiptStatus(row?.status),at=Number(row?.timestamp)*1000;
            if(!status||!validProviderId(row?.id)||row?.recipient_id!==policy.ownerE164.slice(1)||!/^\d{1,12}$/.test(String(row.timestamp))||!Number.isSafeInteger(at)||at<policy.enabledAt-1000||at>clock()+60_000)continue;
            const key=digest(row.id);
            await store.transact(async tx=>{
              const previous=await tx.get(CHAT_WHATSAPP_RECEIPTS,key),ref=await tx.get(CHAT_WHATSAPP_CONTROL,key);
              const next=mergeReceipt(previous,{providerId:row.id,status,at,isTest:true});
              const ids=ref?.isTest===true&&ref.providerId===row.id&&/^[a-f0-9]{64}$/.test(ref.claimId)&&Array.isArray(ref.jobIds)&&ref.jobIds.length<=100&&ref.jobIds.every((id:any)=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id))?ref.jobIds:[];
              const jobs=await Promise.all(ids.map((id:string)=>tx.get(CHAT_WHATSAPP_JOBS,id)));
              // Keep only delivery metadata. A webhook can race the HTTP acceptance response.
              tx.set(CHAT_WHATSAPP_RECEIPTS,key,next);
              jobs.forEach(job=>{if(job?.isTest===true&&job.providerId===row.id&&job.claimId===ref.claimId)tx.set(CHAT_WHATSAPP_JOBS,job.id,{...job,status:jobDelivery(next),deliveryStatus:next.status,finishedAt:clock()});});
              if(ids.length)tx.set(CHAT_WHATSAPP_DISPATCHES,ref.claimId,{claimId:ref.claimId,jobIds:ids,providerId:row.id,status:jobDelivery(next),finishedAt:clock(),isTest:true});
            });
            applied++;
          }
        }
      }
      return{received:true,applied};
    },
  };
}
