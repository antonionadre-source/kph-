import type {Express} from 'express';
import {createConnectedChatHandlers,createUnavailableChatHandlers} from './chat-production-runtime.ts';
import {validChatTestCapture} from './chat-test-runtime.ts';
import {createConnectedChatMailRoutes} from './chat-connected-routes.ts';
import {createConnectedChatWhatsAppRoutes} from './chat-whatsapp-routes.ts';
import {createChatMaintenanceRoutes,claimChatTestRunnerInvocation,finishChatTestRunnerInvocation} from './chat-maintenance.ts';
import {createChatMediaIngestRoutes} from './chat-media-ingest.ts';
import {createChatMediaRoutes} from './chat-media-routes.ts';

/** Construct every optional integration before mounting any of them. A partial
 * production configuration cannot leave half-registered routes or stop Kraken. */
export function createChatApplicationIntegration({env=process.env,getBookingRuntime}:{env?:NodeJS.ProcessEnv;getBookingRuntime:()=>Promise<any>}){
 try{
  const chat=createConnectedChatHandlers({env,getBookingRuntime});
  const mail=createConnectedChatMailRoutes({chatTest:chat,env});
  const whatsapp=createConnectedChatWhatsAppRoutes({chatTest:chat,env});
  const maintenance=createChatMaintenanceRoutes({config:chat.config,env,
   claimInvocation:async(nonce,now)=>{const runtime=await chat.getRuntime();return claimChatTestRunnerInvocation(runtime.db,runtime.config,nonce,now);},
   finishInvocation:async(nonce,summary,now)=>{const runtime=await chat.getRuntime();return finishChatTestRunnerInvocation(runtime.db,runtime.config,nonce,summary,now);},
   runEmail:mail.enabled?()=>mail.runDue():undefined,
   runWhatsApp:whatsapp.enabled?()=>whatsapp.runDue():undefined,
   runMedia:env.KRAKEN_CHAT_MEDIA_ENABLED==='true'?async()=>{const runtime=await chat.getRuntime();if(!runtime.media)throw Error('CHAT_MEDIA_NOT_CONFIGURED');const result=await runtime.media.maintenance({limit:100,...(runtime.mode==='live'?{budgetMs:30000}:{} )});if(result.failed)throw Error('CHAT_MEDIA_CLEANUP_INCOMPLETE');return result;}:undefined,
  });
  const options={getRuntime:chat.getRuntime,getAuth:chat.getAuth,validCapture:(request:any,runtime:any)=>validChatTestCapture(request,runtime.secret,Date.now())};
  const ingest=createChatMediaIngestRoutes(options),media=createChatMediaRoutes(options);
  return{
   config:chat.config,
   mountEarly(app:Express){mail.mountEarly(app);whatsapp.mountEarly(app);if(chat.config)app.use(ingest);maintenance.mountEarly(app);},
   mountAuthenticated(app:Express){app.use(media);app.use(chat.middleware);},
  };
 }catch(error){
  if(env.VERCEL_ENV!=='production'&&env.KRAKEN_CHAT_PRODUCTION_ENABLED!=='true')throw error;
  console.warn('[chat:production-config]',{code:'CHAT_OPTIONAL_CONFIGURATION_UNAVAILABLE'});
  const chat=createUnavailableChatHandlers();
  return{config:null,mountEarly(_app:Express){},mountAuthenticated(app:Express){app.use(chat.middleware);}};
 }
}
