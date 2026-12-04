import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import worker,{runChatTestMaintenance,CHAT_TEST_RUNNER_PATH,CHAT_TEST_RUNNER_URL} from '../infra/chat-test-runner/worker.ts';

const secret='s'.repeat(43),now=1796340000123,nonce='11111111-1111-4111-8111-111111111111';
const summary=()=>new Response(JSON.stringify({data:{environment:'connected-test',email:'ok',whatsapp:'disabled',media:'disabled'}}),{headers:{'Content-Type':'application/json'}});
test('the free runner makes one signed POST to the fixed TEST endpoint with a fifteen-second timeout',async()=>{
  const requests:Request[]=[],timeouts:number[]=[];
  const result=await runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:secret,APP_URL:'https://krakenpfm.ch',url:'https://attacker.test'} as any,{clock:()=>now,randomUUID:()=>nonce,timeout:ms=>{timeouts.push(ms);return new AbortController().signal;},fetcher:async input=>{requests.push(input as Request);return summary();}});
  assert.deepEqual(result,{checked:1,disabled:2});assert.equal(requests.length,1);assert.deepEqual(timeouts,[15000]);
  const request=requests[0],timestamp=String(Math.floor(now/1000));
  assert.equal(request.url,CHAT_TEST_RUNNER_URL);assert.equal(request.url,'https://kpfm-chat-test-20261203.vercel.app'+CHAT_TEST_RUNNER_PATH);assert.equal(request.method,'POST');assert.equal(request.redirect,'manual');assert.equal(await request.text(),'');
  assert.equal(request.headers.get('X-Kraken-Runner-Timestamp'),timestamp);assert.equal(request.headers.get('X-Kraken-Runner-Nonce'),nonce);
  assert.equal(request.headers.get('X-Kraken-Runner-Signature'),crypto.createHmac('sha256',secret).update('POST\n'+CHAT_TEST_RUNNER_PATH+'\n'+timestamp+'\n'+nonce).digest('hex'));
  assert.equal(request.headers.has('Authorization'),false);assert.doesNotMatch(JSON.stringify([...request.headers]),/ssss|customer|address|photo|@/);
});
test('a 302 response cannot forward the signed headers or cause a second request',async()=>{
  let requests=0,redirected=0;const targets:string[]=[];
  const server=createServer((request,response)=>{
    if(request.url==='/redirect'){requests++;response.writeHead(302,{Location:'/attacker'});response.end();}
    else{redirected++;response.end('must never receive a request');}
  });
  server.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  const local='http://127.0.0.1:'+(server.address() as any).port;
  try{
    await assert.rejects(runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:secret},{fetcher:async input=>{
      const request=input as Request;targets.push(request.url);
      // Loopback transport only: preserve the actual Request's redirect policy.
      return fetch(new Request(local+'/redirect',request));
    }}),{message:'CHAT_TEST_RUNNER_FAILED'});
    assert.deepEqual(targets,[CHAT_TEST_RUNNER_URL]);assert.equal(requests,1);assert.equal(redirected,0);
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
});
test('missing secrets or malformed nonce fail before any request',async()=>{
  let calls=0;const fetcher:typeof fetch=async()=>{calls++;return summary();};
  for(const value of['','short',secret+'\n'])await assert.rejects(runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:value},{fetcher}),{message:'CHAT_TEST_RUNNER_CONFIGURATION_REQUIRED'});
  await assert.rejects(runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:secret},{fetcher,randomUUID:()=> 'invalid'}),{message:'CHAT_TEST_RUNNER_FAILED'});assert.equal(calls,0);
});
test('HTTP failures, bad summaries, oversized responses and network exceptions never leak bodies or retry',async()=>{
  const responses=[new Response('PRIVATE failure body',{status:503}),new Response('PRIVATE failure body',{status:200}),new Response(JSON.stringify({data:{environment:'connected-test',email:'ok',whatsapp:'ok',media:'ok',private:'PRIVATE'}})),new Response('x'.repeat(4097)),new Response(JSON.stringify({data:{environment:'production',email:'ok',whatsapp:'ok',media:'ok'}})),new Response(JSON.stringify({data:{environment:'connected-test',email:'failed',whatsapp:'disabled',media:'disabled'}}))];
  for(const response of responses){let calls=0;await assert.rejects(runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:secret},{fetcher:async()=>{calls++;return response;}}),(error:any)=>error.message==='CHAT_TEST_RUNNER_FAILED'&&!error.message.includes('PRIVATE'));assert.equal(calls,1);}
  let calls=0;await assert.rejects(runChatTestMaintenance({KRAKEN_CHAT_TEST_RUNNER_SECRET:secret},{fetcher:async()=>{calls++;throw Error('PRIVATE network secret');}}),{message:'CHAT_TEST_RUNNER_FAILED'});assert.equal(calls,1);
});
test('scheduled registers exactly one task and provides no public HTTP entry point',async()=>{
  assert.equal('fetch' in worker,false);const tasks:Promise<unknown>[]=[];
  worker.scheduled({}, {KRAKEN_CHAT_TEST_RUNNER_SECRET:''},{waitUntil:promise=>{tasks.push(promise);}});
  assert.equal(tasks.length,1);await assert.rejects(tasks[0],{message:'CHAT_TEST_RUNNER_CONFIGURATION_REQUIRED'});
});
test('configuration schedules exactly 144 runs per day and contains no paid services or secret value',async()=>{
  const raw=await readFile(new URL('../infra/chat-test-runner/wrangler.jsonc',import.meta.url),'utf8'),config=JSON.parse(raw);
  assert.deepEqual(config.triggers.crons,['*/10 * * * *']);assert.equal((60/10)*24,144);assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);
  assert.deepEqual(config.secrets.required,['KRAKEN_CHAT_TEST_RUNNER_SECRET']);assert.equal('vars' in config,false);assert.equal('kv_namespaces' in config,false);assert.equal('r2_buckets' in config,false);assert.equal('queues' in config,false);assert.equal('durable_objects' in config,false);assert.doesNotMatch(raw,new RegExp(secret));
});
