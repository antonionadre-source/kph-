/** Free scheduled trigger only. No HTTP handler, credentials for providers or customer data. */
export const CHAT_PRODUCTION_RUNNER_ORIGIN='https://krakenpfm.ch';
export const CHAT_PRODUCTION_RUNNER_PATH='/api/kraken-dashboard/chat/maintenance';
export const CHAT_PRODUCTION_RUNNER_URL=CHAT_PRODUCTION_RUNNER_ORIGIN+CHAT_PRODUCTION_RUNNER_PATH;
export const CHAT_PRODUCTION_RUNNER_TIMEOUT_MS=180_000;
export interface ChatProductionRunnerEnv {KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET:string}
interface Dependencies {fetcher?:typeof fetch;clock?:()=>number;randomUUID?:()=>string;timeout?:(ms:number)=>AbortSignal}
interface ScheduledContext {waitUntil(promise:Promise<unknown>):void}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function readSummary(response:Response){
  if(Number(response.headers.get('Content-Length')||0)>4096||!response.body)throw Error('CHAT_PRODUCTION_RUNNER_FAILED');
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let length=0;
  try{while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>4096){await reader.cancel();throw Error('CHAT_PRODUCTION_RUNNER_FAILED');}parts.push(part.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  const payload=JSON.parse(new TextDecoder().decode(bytes)),data=payload?.data;
  if(!data||payload.environment||Object.keys(payload).join(',')!=='data'||Object.keys(data).sort().join(',')!=='email,environment,media,whatsapp'||data.environment!=='production')throw Error('CHAT_PRODUCTION_RUNNER_FAILED');
  const states=[data.email,data.whatsapp,data.media];
  if(states.some(state=>!['ok','disabled'].includes(state)))throw Error('CHAT_PRODUCTION_RUNNER_FAILED');
  return{checked:states.filter(state=>state==='ok').length,disabled:states.filter(state=>state==='disabled').length};
}

/** Exactly one request. Unknown outcomes are handled by the application's outbox, not retried here. */
export async function runChatProductionMaintenance(env:ChatProductionRunnerEnv,dependencies:Dependencies={}){
  const secret=env?.KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET;
  if(typeof secret!=='string'||!/^[A-Za-z0-9_-]{43,256}$/.test(secret))throw Error('CHAT_PRODUCTION_RUNNER_CONFIGURATION_REQUIRED');
  try{
    const timestamp=String(Math.floor((dependencies.clock||Date.now)()/1000)),nonce=(dependencies.randomUUID||(()=>crypto.randomUUID()))();
    if(!/^\d{1,12}$/.test(timestamp)||!uuid.test(nonce))throw Error('CHAT_PRODUCTION_RUNNER_FAILED');
    const encoder=new TextEncoder(),key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature=await crypto.subtle.sign('HMAC',key,encoder.encode(`POST\n${CHAT_PRODUCTION_RUNNER_PATH}\n${timestamp}\n${nonce}`));
    const hex=Array.from(new Uint8Array(signature),byte=>byte.toString(16).padStart(2,'0')).join('');
    // Before fetch_redirect_error, workerd rejects "error" during construction.
    // "manual" is supported and never follows Location; non-2xx is rejected below.
    const request=new Request(CHAT_PRODUCTION_RUNNER_URL,{method:'POST',redirect:'manual',signal:(dependencies.timeout||AbortSignal.timeout)(CHAT_PRODUCTION_RUNNER_TIMEOUT_MS),headers:{
      Accept:'application/json','X-Kraken-Runner-Timestamp':timestamp,'X-Kraken-Runner-Nonce':nonce,'X-Kraken-Runner-Signature':hex,
    }});
    const response=await(dependencies.fetcher||fetch)(request);
    if(!response.ok){await response.body?.cancel();throw Error('CHAT_PRODUCTION_RUNNER_FAILED');}
    return await readSummary(response);
  }catch{
    // Never propagate provider bodies, request headers, secrets or network exception text.
    throw Error('CHAT_PRODUCTION_RUNNER_FAILED');
  }
}

export default {
  scheduled(_controller:unknown,env:ChatProductionRunnerEnv,ctx:ScheduledContext){ctx.waitUntil(runChatProductionMaintenance(env));},
};
