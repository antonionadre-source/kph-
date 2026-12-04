import crypto from 'node:crypto';
import type {ChatServerConfig} from './chat-production-config.ts';
import express,{type Express,type RequestHandler,type ErrorRequestHandler} from 'express';
import {isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';
import {createChatConnectedWhatsAppRuntime,CHAT_WHATSAPP_PRIVATE_HEADERS,verifyChatWhatsAppWebhook} from './chat-whatsapp-connected.ts';

export const CHAT_TEST_WHATSAPP_WEBHOOK='/api/kraken-dashboard/chat/whatsapp/webhook';
export const CHAT_TEST_WHATSAPP_MAINTENANCE='/api/kraken-dashboard/chat/whatsapp/maintenance';
type Runtime=NonNullable<ReturnType<typeof createChatConnectedWhatsAppRuntime>>;
const equal=(a:string,b:string)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(),crypto.createHash('sha256').update(b).digest());

/** Mount early, before JSON middleware. Disabled means no routes and no runtime or provider access. */
export function createConnectedChatWhatsAppRoutes({chatTest,env=process.env,createRuntime=createChatConnectedWhatsAppRuntime}:{
  chatTest:{config:ChatServerConfig|null;getRuntime():Promise<any>};env?:NodeJS.ProcessEnv;createRuntime?:(options:any)=>Runtime|null;
}){
  const enabled=isChatCloudTestServerConfig(chatTest.config)&&env.KRAKEN_CHAT_TEST_WHATSAPP_ENABLED==='true';
  let initialized:Promise<Runtime>|null=null;
  const unavailable=(response:any)=>response.status(503).json({error:{code:'CHAT_WHATSAPP_UNAVAILABLE'}});
  const getRuntime=()=>initialized||=(async()=>{
    const runtime=await chatTest.getRuntime();
    if(runtime?.config!==chatTest.config||runtime?.mode!=='test')throw Error('CHAT_TEST_RUNTIME_MISMATCH');
    const whatsapp=createRuntime({config:runtime.config,db:runtime.db,auth:runtime.auth,env});
    if(!whatsapp)throw Error('CHAT_WHATSAPP_NOT_CONFIGURED');return whatsapp;
  })();
  const maintenance:RequestHandler=async(request,response,next)=>{
    if(!enabled)return next();response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    const secret=env.KRAKEN_CHAT_TEST_CRON_SECRET||'';
    if(secret.length<32)return unavailable(response);
    if(!equal(request.get('Authorization')||'','Bearer '+secret))return response.status(401).json({error:{code:'UNAUTHORIZED'}});
    try{return await(await getRuntime()).maintenance(request,response,next);}catch{return unavailable(response);}
  };
  const verify:RequestHandler=async(request,response,next)=>{
    if(!enabled)return next();response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    const token=env.KRAKEN_CHAT_TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN||'';
    if(token.length<32)return unavailable(response);
    if(typeof request.query['hub.verify_token']!=='string'||!equal(request.query['hub.verify_token'],token))return response.status(403).json({error:{code:'CHAT_WHATSAPP_VERIFICATION_DENIED'}});
    try{return await(await getRuntime()).verify(request,response,next);}catch{return unavailable(response);}
  };
  const webhook:RequestHandler=async(request,response,next)=>{
    if(!enabled)return next();response.set(CHAT_WHATSAPP_PRIVATE_HEADERS);
    try{verifyChatWhatsAppWebhook(request.body,request.get('X-Hub-Signature-256')||'',env.KRAKEN_CHAT_TEST_WHATSAPP_APP_SECRET||'');}
    catch(error:any){return response.status(error?.status===401?401:error?.status===400?400:503).json({error:{code:error?.code||'CHAT_WHATSAPP_UNAVAILABLE'}});}
    try{return await(await getRuntime()).webhook(request,response,next);}catch{return unavailable(response);}
  };
  const bodyError:ErrorRequestHandler=(error,_request,response,_next)=>response.set(CHAT_WHATSAPP_PRIVATE_HEADERS).status(error?.type==='entity.too.large'?413:400).json({error:{code:'CHAT_WHATSAPP_INVALID_EVENT'}});
  return{enabled,maintenance,webhook,verify,
    /** Call only after the common maintenance endpoint has authenticated its scheduler. */
    async runDue(){if(!enabled)return{mode:'disabled' as const,accepted:0,unknown:0};return(await getRuntime()).service.runDue();},
    mountEarly(app:Express){
    if(!enabled)return;
    app.get(CHAT_TEST_WHATSAPP_WEBHOOK,verify);
    app.post(CHAT_TEST_WHATSAPP_WEBHOOK,express.raw({type:'application/json',limit:256_000}),webhook);
    app.use(CHAT_TEST_WHATSAPP_WEBHOOK,bodyError);
    app.get(CHAT_TEST_WHATSAPP_MAINTENANCE,maintenance);app.post(CHAT_TEST_WHATSAPP_MAINTENANCE,maintenance);
  }};
}
