import type {Firestore} from 'firebase-admin/firestore';
import type {RequestHandler} from 'express';
import crypto from 'node:crypto';
import {assertChatCloudTestDatabase,type ChatCloudTestServerConfig} from './chat-test-config.ts';
import {ChatWhatsAppError,readChatWhatsAppTestPolicy,isChatWhatsAppTestPolicy,registerChatWhatsAppTestTransport,type ChatWhatsAppTestPolicy} from './chat-whatsapp-connected-policy.ts';
import {createChatWhatsAppService,verifyChatWhatsAppWebhook,type ChatWhatsAppTransport,type ChatWhatsAppAlert} from './chat-whatsapp.ts';
import {createChatWhatsAppStore} from './chat-whatsapp-store.ts';

export const CHAT_WHATSAPP_PRIVATE_HEADERS={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const failure=(code:string,status=503,definitelyNotSent=false,permanent=false)=>new ChatWhatsAppError(code,status,definitelyNotSent,permanent);
const equal=(a:string,b:string)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());
async function responseData(response:Response){
  if(Number(response.headers.get('content-length')||0)>64_000||!response.body)throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{while(true){const row=await reader.read();if(row.done)break;size+=row.value.length;if(size>64_000){await reader.cancel();throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');}chunks.push(row.value);}}finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');}
}

/** Official Cloud API only. The caller cannot supply a recipient, body, URL or media. */
export function createGraphChatWhatsAppTestTransport({policy,accessToken,fetcher=fetch}:{policy:ChatWhatsAppTestPolicy;accessToken:string;fetcher?:typeof fetch}):ChatWhatsAppTransport {
  if(!isChatWhatsAppTestPolicy(policy)||typeof accessToken!=='string'||accessToken.length<20||accessToken.length>8192||/[\s\u0000-\u001f]/.test(accessToken))throw failure('CHAT_WHATSAPP_SECRETS_REQUIRED');
  const transport:ChatWhatsAppTransport={async send(alert:ChatWhatsAppAlert){
    if(!alert||Object.keys(alert).some(key=>!['count','claimId'].includes(key))||!Number.isSafeInteger(alert.count)||alert.count<1||alert.count>100||!/^[a-f0-9]{64}$/.test(alert.claimId))throw failure('CHAT_WHATSAPP_INVALID_ALERT',400,true,true);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10_000);
    try{
      const response=await fetcher(`https://graph.facebook.com/${policy.graphVersion}/${policy.phoneNumberId}/messages`,{
        method:'POST',redirect:'error',signal:controller.signal,headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},
        body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:policy.ownerE164.slice(1),type:'template',template:{name:policy.template,language:{code:policy.language},components:[{type:'body',parameters:[{type:'text',text:String(alert.count)},{type:'text',text:policy.dashboardUrl}]}]}}),
      });
      if(!response.ok){
        if(response.status===429)throw failure('CHAT_WHATSAPP_RATE_LIMIT',429,true);
        if([400,401,403,404,413,422].includes(response.status))throw failure('CHAT_WHATSAPP_PROVIDER_REJECTED',response.status,true,true);
        throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');
      }
      const data=await responseData(response),id=data?.messages?.[0]?.id;
      if(data?.messaging_product!=='whatsapp'||!Array.isArray(data.messages)||data.messages.length!==1||typeof id!=='string'||!/^wamid\.[A-Za-z0-9+/=_-]{1,500}$/.test(id)||data.contacts&&(!Array.isArray(data.contacts)||data.contacts.length!==1||data.contacts[0]?.wa_id!==policy.ownerE164.slice(1)))throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');
      return{id};
    }catch(error){if(error instanceof ChatWhatsAppError)throw error;throw failure('CHAT_WHATSAPP_OUTCOME_UNKNOWN');}finally{clearTimeout(timer);}
  }};
  registerChatWhatsAppTestTransport(policy,transport);return transport;
}

/** Returns null while disabled; credentials are never inferred from the live app. */
export function createChatConnectedWhatsAppRuntime({config,db,auth,env=process.env,fetcher=fetch,clock=Date.now}:{
  config:ChatCloudTestServerConfig;db:Firestore;auth:{getUserByEmail(email:string):Promise<any>};
  env?:NodeJS.ProcessEnv;fetcher?:typeof fetch;clock?:()=>number;
}){
  const policy=readChatWhatsAppTestPolicy(config,env,clock());if(!policy)return null;
  assertChatCloudTestDatabase(config,db as any);
  const appSecret=env.KRAKEN_CHAT_TEST_WHATSAPP_APP_SECRET||'',verifyToken=env.KRAKEN_CHAT_TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN||'',cronSecret=env.KRAKEN_CHAT_TEST_CRON_SECRET||'';
  if(!/^[a-f0-9]{32}$/i.test(appSecret)||verifyToken.length<32||cronSecret.length<32)throw failure('CHAT_WHATSAPP_SECRETS_REQUIRED');
  const transport=createGraphChatWhatsAppTestTransport({policy,accessToken:env.KRAKEN_CHAT_TEST_WHATSAPP_ACCESS_TOKEN||'',fetcher});
  const service=createChatWhatsAppService({policy,store:createChatWhatsAppStore(db,config),transport,clock,verifyOwner:async()=>{
    try{const user=await auth.getUserByEmail(policy.ownerEmail);return user?.email===policy.ownerEmail&&user.emailVerified===true&&user.disabled===false&&typeof user.uid==='string'&&user.uid.length>0;}catch{return false;}
  }});
  const verify:RequestHandler=(request,response)=>{
    response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    const challenge=request.query['hub.challenge'];
    if(request.query['hub.mode']!=='subscribe'||typeof request.query['hub.verify_token']!=='string'||!equal(request.query['hub.verify_token'],verifyToken)||typeof challenge!=='string'||!/^\d{1,40}$/.test(challenge))return response.status(403).json({error:{code:'CHAT_WHATSAPP_VERIFICATION_DENIED'}});
    return response.type('text/plain').send(challenge);
  };
  const webhook:RequestHandler=async(request,response)=>{
    response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    try{
      if(!Buffer.isBuffer(request.body))throw failure('RAW_BODY_REQUIRED',400);
      return response.json(await service.receive(request.body,request.get('X-Hub-Signature-256')||'',appSecret));
    }catch(error:any){return response.status(error instanceof ChatWhatsAppError?[400,401,413].includes(error.status)?error.status:503:503).json({error:{code:error instanceof ChatWhatsAppError?error.code:'CHAT_WHATSAPP_UNAVAILABLE'}});}
  };
  const maintenance:RequestHandler=async(request,response)=>{
    response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    if(!equal(request.get('Authorization')||'','Bearer '+cronSecret))return response.status(401).json({error:{code:'UNAUTHORIZED'}});
    try{return response.json(await service.runDue());}catch{return response.status(503).json({error:{code:'CHAT_WHATSAPP_UNAVAILABLE'}});}
  };
  return{policy,service,verify,webhook,maintenance};
}
export {verifyChatWhatsAppWebhook};
