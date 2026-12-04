import crypto from 'node:crypto';
import type {RequestHandler} from 'express';
import {assertChatCloudTestDatabase,isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';
import {createChatEmailStore} from './chat-email-store.ts';
import type {Firestore} from 'firebase-admin/firestore';
import {createChatEmailService,ChatEmailError,type ChatEmailTransport,type ChatTestMail,type ReceivedChatEmail} from './chat-email.ts';
import {senderMailbox} from './booking-email-suppression.ts';
import {verifyResendWebhook} from './booking-webhooks.ts';
import {createConnectedChatEmailPolicy,isConnectedChatEmailPolicy,connectedChatRecipientAllowed,connectedChatSenderMatches,registerConnectedChatTransport,type ConnectedChatEmailPolicy} from './chat-email-connected-policy.ts';
export {createConnectedChatEmailPolicy};

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const digest=(value:string)=>crypto.createHash('sha256').update(value).digest('hex');
const suppressions='kraken_chat_email_suppressions';
function failure(code:string,status=503,definitelyNotSent=false,permanent=false){return Object.assign(new ChatEmailError(code,status),{definitelyNotSent,permanent});}
function requireKey(apiKey:string){if(!/^re_[A-Za-z0-9_-]{16,200}$/.test(apiKey))throw failure('CHAT_TEST_RESEND_KEY_REQUIRED');}
async function responseData(response:Response){
  const length=Number(response.headers.get('content-length')||0);if(length>512000)throw failure('CHAT_TEST_RESEND_RESPONSE_INVALID');
  if(!response.body)throw failure('CHAT_TEST_RESEND_RESPONSE_INVALID');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{while(true){const result=await reader.read();if(result.done)break;total+=result.value.length;if(total>512000){await reader.cancel();throw failure('CHAT_TEST_RESEND_RESPONSE_INVALID');}chunks.push(result.value);}}finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure('CHAT_TEST_RESEND_RESPONSE_INVALID');}
}

/** Network send capability: exact TEST recipients, fixed Resend API, no production fallback. */
export function createResendChatTestTransport({policy,apiKey,isSuppressed,fetcher=fetch}:{policy:ConnectedChatEmailPolicy;apiKey:string;isSuppressed:(email:string)=>Promise<boolean>;fetcher?:typeof fetch}):ChatEmailTransport{
  if(!isConnectedChatEmailPolicy(policy)||typeof isSuppressed!=='function')throw failure('CHAT_TEST_MAIL_CONFIGURATION_REQUIRED');requireKey(apiKey);
  const transport:ChatEmailTransport={async send(message:Omit<ChatTestMail,'id'>){
    if(!connectedChatRecipientAllowed(policy,message.to))throw failure('CHAT_MAIL_RECIPIENT_BLOCKED',403,true,true);
    let blocked:boolean;try{blocked=await isSuppressed(message.to);}catch{throw failure('CHAT_TEST_SUPPRESSION_UNAVAILABLE',503,true);}
    if(blocked)throw failure('CHAT_MAIL_RECIPIENT_SUPPRESSED',409,true,true);
    if(!message.subject.startsWith('[TEST] ')||message.text.length>240000||message.html.length>2000000||!/^chat-test:[a-f0-9]{64}$/.test(message.idempotencyKey)||message.replyTo&&senderMailbox(message.replyTo)?.split('@')[1]!==policy.replyDomain)throw failure('CHAT_TEST_MAIL_INVALID',400,true,true);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetcher('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:controller.signal,headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':message.idempotencyKey},body:JSON.stringify({from:policy.from,to:[policy.deliverToPrimary?'antonionadre2@gmail.com':message.to],subject:message.subject,text:message.text,html:message.html,...(message.replyTo?{reply_to:message.replyTo}:{}),headers:{'Auto-Submitted':'auto-generated','X-Kraken-Chat-Notification':'1'},tags:[{name:'environment',value:'kraken_chat_test'}]})});
      if(!response.ok){
        if(response.status===429)throw failure('CHAT_TEST_RESEND_RATE_LIMIT',429,true);
        if([400,401,403,404,413,422].includes(response.status))throw failure('CHAT_TEST_RESEND_REJECTED',response.status,true,true);
        throw failure('CHAT_TEST_RESEND_OUTCOME_UNKNOWN');
      }
      const data=await responseData(response);if(!uuid.test(data?.id))throw failure('CHAT_TEST_RESEND_OUTCOME_UNKNOWN');return{id:data.id};
    }catch(error){if(error instanceof ChatEmailError)throw error;throw failure('CHAT_TEST_RESEND_OUTCOME_UNKNOWN');}finally{clearTimeout(timer);}
  }};
  registerConnectedChatTransport(policy,transport);return transport;
}

/** Attestation is bound to the object retrieved from the authenticated provider API.
 * Arbitrary Authentication-Results headers or an injected `authentication` field
 * never pass. Official API: /emails/receiving/:id, authentication response object. */
export function createResendChatReceiver({policy,apiKey,fetcher=fetch}:{policy:ConnectedChatEmailPolicy;apiKey:string;fetcher?:typeof fetch}){
  if(!isConnectedChatEmailPolicy(policy))throw failure('CHAT_TEST_MAIL_CONFIGURATION_REQUIRED');requireKey(apiKey);
  const authenticated=new WeakSet<object>();
  return{
    async fetchReceived(id:string):Promise<ReceivedChatEmail>{
      if(!uuid.test(id))throw failure('CHAT_EMAIL_INVALID_EVENT',400);
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
      try{
        const response=await fetcher(`https://api.resend.com/emails/receiving/${id}?html_format=cid`,{method:'GET',redirect:'error',signal:controller.signal,headers:{Authorization:'Bearer '+apiKey,Accept:'application/json'}});
        if(!response.ok)throw failure('CHAT_TEST_RECEIVING_UNAVAILABLE');const data=await responseData(response);
        if(data?.id!==id||!connectedChatRecipientAllowed(policy,data.from)||!connectedChatSenderMatches(policy,policy.ownerEmail,data.from)||!Array.isArray(data.to)||data.to.length!==1||senderMailbox(data.to[0])?.split('@')[1]!==policy.replyDomain||typeof data.text!=='string'&&data.text!==null||typeof data.html!=='string'&&data.html!==null||data.headers&&(!data.headers||typeof data.headers!=='object'||Array.isArray(data.headers)))throw failure('CHAT_EMAIL_INVALID_EVENT',400);
        const email:ReceivedChatEmail=Object.freeze({id,from:data.from,to:Object.freeze([...data.to]) as unknown as string[],text:data.text,html:data.html,...(typeof data.message_id==='string'?{message_id:data.message_id}:{}),headers:Object.freeze({...data.headers||{}})});
        // Resend's DKIM pass includes From-domain alignment. Its DMARC gray also
        // covers aligned mail from p=none domains, including these Gmail accounts.
        // This exception stays behind the exact TEST sender and policy checks above.
        if(data.authentication?.dkim==='pass'&&['pass','gray'].includes(data.authentication?.dmarc))authenticated.add(email);
        return email;
      }catch(error){if(error instanceof ChatEmailError)throw error;throw failure('CHAT_TEST_RECEIVING_UNAVAILABLE');}finally{clearTimeout(timer);}
    },
    verifyInboundSender:async(email:ReceivedChatEmail)=>authenticated.has(email),
  };
}

/** TEST-only suppression ledger; no production subscriber or booking outbox is touched. */
export function createChatTestSuppressionStore(db:Firestore,policy:ConnectedChatEmailPolicy){
  if(!isConnectedChatEmailPolicy(policy)||String((db as any).projectId)!==policy.projectId)throw failure('CHAT_TEST_MAIL_CONFIGURATION_REQUIRED');
  return{
    async isSuppressed(email:string){if(!connectedChatRecipientAllowed(policy,email))return true;return(await db.collection(suppressions).doc(digest('antonionadre2@gmail.com')).get()).exists;},
    async apply(raw:Buffer,headers:Record<string,string>,secret:string){
      const{id,event}=verifyResendWebhook(raw,headers,secret);
      if(!['email.bounced','email.complained','email.suppressed'].includes(event.type))return{received:true,ignored:true};
      const data=event.data,tag=data?.tags?.environment;
      if(senderMailbox(data?.from)!==senderMailbox(policy.from)||tag!=='kraken_chat_test'||!Array.isArray(data.to)||data.to.length!==1||!connectedChatRecipientAllowed(policy,data.to[0]))return{received:true,ignored:true};
      const email='antonionadre2@gmail.com',ref=db.collection(suppressions).doc(digest(email));
      await db.runTransaction(async tx=>{const previous=(await tx.get(ref)).data();if(previous?.eventId===id)return;tx.set(ref,{emailHash:digest(email),eventId:id,reason:event.type,createdAt:new Date().toISOString(),isTest:true});});
      return{received:true};
    },
  };
}

/** Ready for a separately configured TEST runtime. No inherited provider secret is used. */
export function createChatConnectedEmailRuntime({config,db,auth,chat,env,fetcher=fetch,clock=Date.now}:{
  config:ChatCloudTestServerConfig;db:Firestore;auth:{getUser(uid:string):Promise<any>};
  chat:{send:(actor:any,key:string,input:any,internal?:{channel:'E-Mail'})=>Promise<any>};
  env:NodeJS.ProcessEnv;fetcher?:typeof fetch;clock?:()=>number;
}){
  if(env.KRAKEN_CHAT_TEST_EMAIL_ENABLED!=='true'||!isChatCloudTestServerConfig(config))throw failure('CHAT_TEST_MAIL_CONFIGURATION_REQUIRED');assertChatCloudTestDatabase(config,db as any);
  const policy=createConnectedChatEmailPolicy({mode:'test',projectId:config.projectId,origin:config.origin,allowedRecipients:[...config.allowedEmails],ownerEmail:env.KRAKEN_CHAT_TEST_OWNER_EMAIL||'antonionadre2@gmail.com',from:env.KRAKEN_CHAT_TEST_EMAIL_FROM||'',replyDomain:env.KRAKEN_CHAT_TEST_REPLY_DOMAIN||'',deliverToPrimary:env.KRAKEN_CHAT_TEST_DELIVER_TO_PRIMARY==='true'});
  const webhookSecret=env.KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET||'',replySecret=env.KRAKEN_CHAT_TEST_REPLY_SECRET||'',cronSecret=env.KRAKEN_CHAT_TEST_CRON_SECRET||'';
  if(!/^whsec_[A-Za-z0-9+/=]{24,}$/.test(webhookSecret)||replySecret.length<32||cronSecret.length<32)throw failure('CHAT_TEST_MAIL_SECRETS_REQUIRED');
  const suppression=createChatTestSuppressionStore(db,policy);
  const sink=createResendChatTestTransport({policy,apiKey:env.KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY||'',isSuppressed:suppression.isSuppressed,fetcher});
  const receiver=createResendChatReceiver({policy,apiKey:env.KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY||'',fetcher});
  const service=createChatEmailService({store:createChatEmailStore(db,config),sink,connectedPolicy:policy,ownerEmail:policy.ownerEmail,ownerLocale:env.KRAKEN_CHAT_TEST_OWNER_LOCALE==='de'?'de':'es',origin:policy.origin,replyDomain:policy.replyDomain,replySecret,webhookSecret,clock,...receiver,
    identity:async uid=>{const user=await auth.getUser(uid);return{uid:user.uid,email:user.email||'',emailVerified:user.emailVerified===true,disabled:user.disabled===true,name:user.displayName||''};},appendInbound:chat.send,
  });
  const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
  const webhook:RequestHandler=async(req,res)=>{
    res.set(privateHeaders);
    try{
      if(req.method!=='POST'||!Buffer.isBuffer(req.body))throw failure('RAW_BODY_REQUIRED',400);
      const headers=Object.fromEntries(['svix-id','svix-timestamp','svix-signature'].map(key=>[key,req.get(key)||'']));
      const result=await service.receive(req.body,headers);
      await suppression.apply(req.body,headers,webhookSecret);
      return res.json(result);
    }catch(error:any){
      const status=error?.status||503,code=error?.code||'CHAT_TEST_EMAIL_UNAVAILABLE';
      // Permanent authenticated payload rejections are recorded/acknowledged by
      // code, preventing infinite provider redelivery. A bad signature stays401.
      if([400,403,413].includes(status))return res.status(200).json({received:true,rejected:true,code});
      return res.status(status===401?401:503).json({error:{code}});
    }
  };
  const maintenance:RequestHandler=async(req,res)=>{
    res.set(privateHeaders);if(!['GET','POST'].includes(req.method))return res.status(405).end();
    const supplied=digest(req.get('Authorization')||''),expected=digest('Bearer '+cronSecret);
    if(!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return res.status(401).json({error:{code:'UNAUTHORIZED'}});
    try{return res.json(await service.runDue());}catch{return res.status(503).json({error:{code:'CHAT_TEST_EMAIL_UNAVAILABLE'}});}
  };
  return{policy,service,webhook,maintenance,suppression};
}
