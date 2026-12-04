import type {Express,RequestHandler} from 'express';
import {isChatProductionServerConfig,isChatServerConfig,type ChatServerConfig} from './chat-production-config.ts';
import {OAuth2Client} from 'google-auth-library';
import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';

export const CHAT_TEST_MAINTENANCE='/api/kraken-dashboard/chat/maintenance';
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const runnerEmail='kraken-chat-test-runner@kraken-chat-test.iam.gserviceaccount.com';
type Claims={iss?:string;aud?:string|string[];sub?:string;email?:string;email_verified?:boolean;iat?:number;exp?:number};
type Verify=(token:string,audience:string)=>Promise<Claims|null|undefined>;

/** A free Worker signs each call; no reusable credential is sent over HTTP. */
export function verifyChatTestRunnerHeaders(input:{timestamp?:string;nonce?:string;signature?:string},secret:string,now=Date.now()):boolean{
  const{timestamp='',nonce='',signature=''}=input;
  if(!/^[A-Za-z0-9_-]{43,256}$/.test(secret)||!/^\d{10}$/.test(timestamp)||Math.abs(Math.floor(now/1000)-Number(timestamp))>60||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(signature))return false;
  const expected=crypto.createHmac('sha256',secret).update('POST\n'+CHAT_TEST_MAINTENANCE+'\n'+timestamp+'\n'+nonce).digest();
  return crypto.timingSafeEqual(expected,Buffer.from(signature,'hex'));
}

/** Small private replay ledger; expires via this runner, without paid Firestore TTL. */
export async function claimChatTestRunnerInvocation(db:Firestore,config:ChatServerConfig,nonce:string,now:number){
  if(!isChatServerConfig(config)||(db as any).projectId!==config.projectId||db.databaseId!==config.databaseId||!/^[a-f0-9-]{36}$/.test(nonce))throw Error('CHAT_TEST_RUNNER_SCOPE_REQUIRED');
  const collection=db.collection('kraken_chat_runner_invocations'),id=crypto.createHash('sha256').update(nonce).digest('hex');
  try{await collection.doc(id).create({createdAt:now,expiresAt:now+120000,state:'processing',isTest:config.environment!=='production'});}catch(error:any){if(error?.code===6||error?.code==='already-exists')return false;throw error;}
  const expired=await collection.where('expiresAt','<',now).limit(200).get();
  if(!expired.empty){const batch=db.batch();for(const row of expired.docs)batch.delete(row.ref);await batch.commit();}
  return true;
}

export async function finishChatTestRunnerInvocation(db:Firestore,config:ChatServerConfig,nonce:string,summary:Record<string,string>,now:number){
  if(!isChatServerConfig(config)||(db as any).projectId!==config.projectId||db.databaseId!==config.databaseId||!/^[a-f0-9-]{36}$/.test(nonce)||Object.keys(summary).sort().join(',')!=='email,media,whatsapp'||Object.values(summary).some(value=>!['ok','disabled','failed'].includes(value)))throw Error('CHAT_TEST_RUNNER_SCOPE_REQUIRED');
  const id=crypto.createHash('sha256').update(nonce).digest('hex');
  await db.collection('kraken_chat_runner_invocations').doc(id).update({finishedAt:now,state:Object.values(summary).includes('failed')?'failed':'ok',result:summary});
}

/** Cloud Scheduler signs each invocation. No reusable secret appears in a job URL. */
export function createChatTestSchedulerVerifier(verify?:Verify,clock=Date.now){
  const client=verify?null:new OAuth2Client();
  const trusted:Verify=verify|| (async(token,audience)=>(await client!.verifyIdToken({idToken:token,audience})).getPayload());
  return async(authorization:string|undefined,audience:string)=>{
    const token=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization||'')?.[1];
    if(!token||token.length>8192)return false;
    try{
      const p=await trusted(token,audience),now=Math.floor(clock()/1000);
      return !!p&&['https://accounts.google.com','accounts.google.com'].includes(p.iss||'')&&p.aud===audience&&p.email===runnerEmail&&p.email_verified===true&&/^\d{8,30}$/.test(p.sub||'')&&Number.isInteger(p.iat)&&Number.isInteger(p.exp)&&p.iat!<=now+60&&p.iat!>=now-3600&&p.exp!>now&&p.exp!-p.iat!<=3600;
    }catch{return false;}
  };
}

/** Branded environment only. Authentication completes before any database/provider work. */
export function createChatMaintenanceRoutes({config,env=process.env,runEmail,runWhatsApp,runMedia,verify,claimInvocation,finishInvocation,clock=Date.now}:{
  config:ChatServerConfig|null;env?:NodeJS.ProcessEnv;
  runEmail?:()=>Promise<unknown>;runWhatsApp?:()=>Promise<unknown>;runMedia?:()=>Promise<unknown>;verify?:Verify;claimInvocation?:(nonce:string,now:number)=>Promise<boolean>;finishInvocation?:(nonce:string,summary:Record<string,string>,now:number)=>Promise<void>;clock?:()=>number;
}){
  const production=isChatProductionServerConfig(config);
  const enabled=production?env.KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED==='true':env.KRAKEN_CHAT_TEST_SCHEDULER_ENABLED==='true'&&isChatCloudTestServerConfig(config);
  const runnerSecret=(production?env.KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET:env.KRAKEN_CHAT_TEST_RUNNER_SECRET)||'';
  const audience=enabled?config!.origin+CHAT_TEST_MAINTENANCE:'';
  const provider=production?'cloudflare':env.KRAKEN_CHAT_TEST_SCHEDULER_PROVIDER||'google-oidc';
  // Only this identity with this exact audience can trigger the permanent job.
  if(enabled&&(provider==='google-oidc'?(env.KRAKEN_CHAT_TEST_SCHEDULER_AUDIENCE!==audience||env.KRAKEN_CHAT_TEST_SCHEDULER_EMAIL!==runnerEmail):provider!=='cloudflare'||!/^[A-Za-z0-9_-]{43,256}$/.test(runnerSecret)||!claimInvocation))throw Error('CHAT_TEST_SCHEDULER_CONFIGURATION_REQUIRED');
  const authenticate=provider==='google-oidc'?createChatTestSchedulerVerifier(verify,clock):null;
  const handler:RequestHandler=async(req,res,next)=>{
    if(!enabled)return next();res.set(headers);
    if(req.method!=='POST')return res.status(405).json({error:{code:'METHOD_NOT_ALLOWED'}});
    let invocationNonce:string|undefined;
    if(provider==='cloudflare'){
      const timestamp=req.get('X-Kraken-Runner-Timestamp'),nonce=req.get('X-Kraken-Runner-Nonce'),signature=req.get('X-Kraken-Runner-Signature');
      if(!verifyChatTestRunnerHeaders({timestamp,nonce,signature},runnerSecret,clock()))return res.status(401).json({error:{code:'UNAUTHORIZED'}});
      try{if(!await claimInvocation!(nonce!,clock()))return res.status(409).json({error:{code:'RUNNER_INVOCATION_REPLAY'}});}catch{return res.status(503).json({error:{code:'RUNNER_UNAVAILABLE'}});}
      invocationNonce=nonce;
    }else if(!(await authenticate!(req.get('Authorization'),audience)))return res.status(401).json({error:{code:'UNAUTHORIZED'}});
    // Each queue claims its own jobs atomically. A retry cannot duplicate a send.
    const names=['email','whatsapp','media'] as const,runners=[runEmail,runWhatsApp,runMedia];
    const results=await Promise.all(runners.map(async run=>{if(!run)return'disabled';try{await run();return'ok';}catch{return'failed';}}));
    const data=Object.fromEntries(names.map((name,index)=>[name,results[index]]));
    if(invocationNonce&&finishInvocation){try{await finishInvocation(invocationNonce,data,clock());}catch{return res.status(503).json({error:{code:'RUNNER_STATUS_UNAVAILABLE'}});}}
    return res.status(results.includes('failed')?503:200).json({data:{environment:production?'production':'connected-test',...data}});
  };
  return{enabled,handler,mountEarly(app:Express){if(enabled)app.all(CHAT_TEST_MAINTENANCE,handler);}};
}
