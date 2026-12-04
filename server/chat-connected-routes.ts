import crypto from 'node:crypto';
import {isChatProductionServerConfig,type ChatServerConfig} from './chat-production-config.ts';
import {createChatProductionEmailRuntime} from './chat-production-email.ts';
import express,{type Express,type RequestHandler,type ErrorRequestHandler} from 'express';
import {verifyResendWebhook} from './booking-webhooks.ts';
import {createChatConnectedEmailRuntime} from './chat-email-connected.ts';
import {isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';

export const CHAT_TEST_MAIL_WEBHOOK='/api/kraken-dashboard/chat/email/webhook';
export const CHAT_TEST_MAIL_MAINTENANCE='/api/kraken-dashboard/chat/email/maintenance';
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const hash=(text:string)=>crypto.createHash('sha256').update(text).digest();
const publicFailureCodes=new Set(['CHAT_TEST_NOT_READY','CHAT_TEST_PROJECT_MISMATCH','CHAT_TEST_DATABASE_MISMATCH','CHAT_TEST_MAIL_SECRETS_REQUIRED','CHAT_TEST_RESEND_KEY_REQUIRED','CHAT_TEST_MAIL_CONFIGURATION_REQUIRED']);
type ChatTestRuntime={config:ChatServerConfig|null;getRuntime():Promise<any>};
type MailRuntime=Pick<ReturnType<typeof createChatConnectedEmailRuntime>,'webhook'|'maintenance'> & {service?:{runDue():Promise<unknown>}};

/** Registers nothing unless a separately verified cloud TEST explicitly enables mail. */
export function createConnectedChatMailRoutes({chatTest,env=process.env,createMailRuntime=createChatConnectedEmailRuntime}:{
  chatTest:ChatTestRuntime;env?:NodeJS.ProcessEnv;createMailRuntime?:(options:any)=>MailRuntime;
}){
  const production=isChatProductionServerConfig(chatTest.config);
  const enabled=production?env.KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED==='true':isChatCloudTestServerConfig(chatTest.config)&&env.KRAKEN_CHAT_TEST_EMAIL_ENABLED==='true';
  let initialized:Promise<MailRuntime>|null=null;
  const unavailable=(response:any,code=production?'CHAT_EMAIL_UNAVAILABLE':'CHAT_TEST_EMAIL_UNAVAILABLE')=>response.status(503).json({error:{code}});
  const getMailRuntime=()=>initialized||=(async()=>{
    const runtime=await chatTest.getRuntime();
    if(!runtime||runtime.config!==chatTest.config||runtime.mode!==(production?'live':'test'))throw new Error('CHAT_TEST_RUNTIME_MISMATCH');
    if(production)return createChatProductionEmailRuntime({config:runtime.config,db:runtime.db,auth:runtime.auth,sendEmail:runtime.sendEmail,env});
    return createMailRuntime({config:runtime.config,db:runtime.db,auth:runtime.auth,chat:runtime.chat,env});
  })();
  const webhook:RequestHandler=async(request,response,next)=>{
    if(!enabled)return next();response.set(headers);
    if(production)return unavailable(response,'CHAT_RECEIVING_NOT_CONFIGURED');
    const secret=env.KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET||'';
    if(!/^whsec_[A-Za-z0-9+/=]{24,}$/.test(secret))return unavailable(response,'CHAT_TEST_EMAIL_NOT_CONFIGURED');
    if(!Buffer.isBuffer(request.body))return response.status(400).json({error:{code:'RAW_BODY_REQUIRED'}});
    try{verifyResendWebhook(request.body,Object.fromEntries(['svix-id','svix-timestamp','svix-signature'].map(key=>[key,request.get(key)||''])),secret);}
    catch{return response.status(401).json({error:{code:'INVALID_SIGNATURE'}});}
    try{return await(await getMailRuntime()).webhook(request,response,next);}catch(error:any){return unavailable(response,publicFailureCodes.has(error?.code)?error.code:undefined);}
  };
  const maintenance:RequestHandler=async(request,response,next)=>{
    if(!enabled)return next();response.set(headers);
    const secret=(production?env.KRAKEN_CHAT_PRODUCTION_EMAIL_CRON_SECRET:env.KRAKEN_CHAT_TEST_CRON_SECRET)||'';
    if(secret.length<32)return unavailable(response,production?'CHAT_EMAIL_NOT_CONFIGURED':'CHAT_TEST_EMAIL_NOT_CONFIGURED');
    if(!crypto.timingSafeEqual(hash(request.get('Authorization')||''),hash('Bearer '+secret)))return response.status(401).json({error:{code:'UNAUTHORIZED'}});
    try{return await(await getMailRuntime()).maintenance(request,response,next);}catch(error:any){return unavailable(response,publicFailureCodes.has(error?.code)?error.code:undefined);}
  };
  const bodyError:ErrorRequestHandler=(error,_request,response,_next)=>{
    response.set(headers);return response.status(error?.type==='entity.too.large'?413:400).json({error:{code:error?.type==='entity.too.large'?'BODY_TOO_LARGE':'INVALID_REQUEST'}});
  };
  return{
    enabled,webhook,maintenance,
    /** The common OIDC endpoint authenticates its scheduler before calling this. */
    async runDue(){if(!enabled)return{mode:'disabled'};const mail=await getMailRuntime();if(!mail.service)throw new Error('CHAT_TEST_EMAIL_UNAVAILABLE');return mail.service.runDue();},
    /** Call before any global/body JSON or authenticated dashboard middleware. */
    mountEarly(app:Express){
      if(!enabled)return;
      if(!production){app.post(CHAT_TEST_MAIL_WEBHOOK,express.raw({type:'application/json',limit:'32kb'}),webhook);app.use(CHAT_TEST_MAIL_WEBHOOK,bodyError);}
      app.get(CHAT_TEST_MAIL_MAINTENANCE,maintenance);
      app.post(CHAT_TEST_MAIL_MAINTENANCE,maintenance);
    },
  };
}
