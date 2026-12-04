import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {safeConnectedBrowserFailure,sendConnectedChat,safeChatRequestMetadata,safeChatResponseMetadata,acknowledgeNecessaryCookieNotice,captureAuthenticatedOwnerObstruction} from './chat-connected-cloud.browser.mjs';

test('connected browser diagnostics redact expressions, private messages, stack and assertion data',()=>{
  const marker='SYNTHETIC_PRIVATE_VALUE_DO_NOT_PRINT';
  for(const [error,category] of [
    [new Error('Browser condition did not become true: '+marker),'browser_condition_timeout'],
    [new Error('Chrome timeout: Runtime.evaluate '+marker),'browser_command_timeout'],
    [Object.assign(new Error(marker),{code:'ERR_ASSERTION',actual:marker,expected:marker}),'assertion_failed'],
    [Object.assign(new Error(marker),{code:'ENOSPC',path:marker}),'filesystem_capacity'],
    [new Error('REAL_FIREBASE_PASSWORD_LOGIN_NOT_OBSERVED'),'firebase_login_not_observed'],
  ]){
    const result=safeConnectedBrowserFailure(error,'owner-unread-roundtrip');assert.deepEqual(result,{stage:'owner-unread-roundtrip',category});assert.equal(JSON.stringify(result).includes(marker),false);
  }
  assert.deepEqual(safeConnectedBrowserFailure({name:marker,message:marker,chatTestDiagnostic:{stage:marker,category:marker}},marker),{stage:'configuration',category:'browser_runtime_failure'});
});
test('stored failure stage survives cleanup and only the two approved fields are returned',()=>{
  const result=safeConnectedBrowserFailure({chatTestDiagnostic:{stage:'customer-login-dashboard',category:'browser_condition_timeout',token:'SYNTHETIC_PRIVATE_TOKEN'}},'cleanup-complete');
  assert.deepEqual(result,{stage:'customer-login-dashboard',category:'browser_condition_timeout'});
});
test('config-only command emits safe progress/failure and terminates without starting a browser',()=>{
  const marker='SYNTHETIC_ONLY_NOT_A_PASSWORD';
  const env={PATH:process.env.PATH,KRAKEN_CHAT_CONNECTED_BROWSER_TEST:'true',KRAKEN_CHAT_CONNECTED_ACK_WRITES:'kraken-chat-test',KRAKEN_CHAT_TEST_ORIGIN:'https://kpfm-chat-test-20261203.vercel.app',KRAKEN_CHAT_TEST_OWNER_PASSWORD:marker,KRAKEN_CHAT_TEST_CUSTOMER_PASSWORD:marker};
  for(const [origin,status] of [[env.KRAKEN_CHAT_TEST_ORIGIN,0],['https://krakenpfm.ch',1]]){
    const result=spawnSync(process.execPath,['tests/chat-connected-cloud.browser.mjs','--check-config'],{env:{...env,KRAKEN_CHAT_TEST_ORIGIN:origin},encoding:'utf8',timeout:3000});
    assert.equal(result.status,status);assert.equal(result.error,undefined);assert.equal((result.stdout+result.stderr).includes(marker),false);
    assert.deepEqual(JSON.parse(result.stdout.trim().split('\n')[0]),{chatTestProgress:{stage:'configuration'}});
    if(status)assert.deepEqual(JSON.parse(result.stderr.trim()),{chatTestFailed:{stage:'configuration',category:'configuration_rejected'}});
    else assert.equal(JSON.parse(result.stdout.trim().split('\n').at(-1)).browserStarted,false);
  }
});

function physicalBrowser(mode,text){
  const calls=[],listeners=new Map();let clicked=false;
  const baseline={pendingCount:0,messageCount:2,pendingChars:0,inputChars:text.length,formValid:true,sendDisabled:false,noticePresent:false,errorPresent:false};
  const browser={
    on:(name,callback)=>listeners.set(name,callback),waitFor:async expression=>{calls.push({wait:expression});},
    send:async(method,params={})=>{calls.push({method,params});if(method==='Input.dispatchMouseEvent'&&params.type==='mouseReleased'){clicked=true;if(mode==='post')listeners.get('Network.requestWillBeSent')?.({request:{method:'POST',url:'https://kpfm-chat-test-20261203.vercel.app/api/kraken-dashboard/chat/messages'}});}return{};},
    evaluate:async expression=>{
      calls.push({evaluate:expression});
      if(expression.includes('getBoundingClientRect'))return{x:120,y:300,visible:true,hit:mode!=='obstructed'};
      if(expression.includes('pendingCount:document.querySelectorAll'))return clicked&&mode==='post'?{...baseline,inputChars:0,messageCount:3}:clicked&&mode==='pending'?{...baseline,inputChars:0,pendingCount:1,pendingChars:text.length,sendDisabled:true}:baseline;
      return true;
    },
  };
  return{browser,calls};
}
test('chat send uses native input and physical button press/release, with content-free POST diagnostics',async()=>{
  const marker='SYNTHETIC_PRIVATE_MESSAGE',f=physicalBrowser('post',marker),diagnostics=[];
  const result=await sendConnectedChat(f.browser,marker,{observationMs:0,onDiagnostic:data=>diagnostics.push(data)});
  assert.deepEqual(result,{postRequests:1,clientStateChanged:true});
  assert.equal(f.calls.some(call=>call.method==='Page.bringToFront'),true);
  assert.deepEqual(f.calls.find(call=>call.method==='Input.insertText').params,{text:marker});
  assert.deepEqual(f.calls.filter(call=>call.method==='Input.dispatchMouseEvent').map(call=>call.params.type),['mouseMoved','mousePressed','mouseReleased']);
  assert.equal(f.calls.some(call=>call.evaluate?.includes('requestSubmit')),false);
  assert.equal(diagnostics.length,1);assert.equal(diagnostics[0].postRequests,1);assert.equal(diagnostics[0].messageChars,marker.length);
  assert.equal(JSON.stringify(diagnostics).includes(marker),false);
});
test('chat send classifies an inactive physical click and an obstructed button without private details',async()=>{
  for(const [mode,category] of [['inactive','send_not_dispatched'],['obstructed','send_button_obstructed']]){
    const marker='SYNTHETIC_PRIVATE_MESSAGE',f=physicalBrowser(mode,marker),diagnostics=[];
    await assert.rejects(sendConnectedChat(f.browser,marker,{observationMs:0,onDiagnostic:data=>diagnostics.push(data)}),error=>safeConnectedBrowserFailure(error,'customer-send').category===category);
    assert.equal(diagnostics[0].postRequests,0);assert.equal(JSON.stringify(diagnostics).includes(marker),false);
  }
});
test('a visible pending state is reported while a POST has not yet started',async()=>{
  const marker='SYNTHETIC_PRIVATE_MESSAGE',f=physicalBrowser('pending',marker),diagnostics=[];
  assert.deepEqual(await sendConnectedChat(f.browser,marker,{observationMs:0,onDiagnostic:data=>diagnostics.push(data)}),{postRequests:0,clientStateChanged:true});
  assert.equal(diagnostics[0].pendingCount,1);assert.equal(diagnostics[0].sendDisabled,true);
});
test('POST metadata captures noncanonical locale and INVALID_LOCALE without exposing message, identity or field values',()=>{
  const marker='SYNTHETIC_PRIVATE_MESSAGE',uid='SYNTHETIC_PRIVATE_UID';
  const request=safeChatRequestMetadata(JSON.stringify({conversationId:uid,text:marker,locale:'de-CH',bookingId:null}),uid);
  assert.deepEqual(request,{jsonValid:true,jsonKeys:['bookingId','conversationId','locale','text'],valueTypes:{conversationId:'string',text:'string',locale:'string',bookingId:'null'},locale:'OTHER',conversationIdMatchesKnownUID:true,textLength:marker.length});
  const response=safeChatResponseMetadata(JSON.stringify({error:{code:'INVALID_LOCALE',message:marker,fields:{locale:marker}},data:{text:marker,token:marker}}),400);
  assert.deepEqual(response,{status:400,errorCode:'INVALID_LOCALE',fieldKeys:['locale']});
  for(const secret of [marker,uid,'de-CH'])assert.equal(JSON.stringify({request,response}).includes(secret),false);
});
test('unapproved POST keys/error values are classified and successful private bodies are ignored',()=>{
  const marker='SYNTHETIC_PRIVATE_VALUE';
  assert.deepEqual(safeChatResponseMetadata(JSON.stringify({data:{text:marker,token:marker}}),200),{status:200,errorCode:null,fieldKeys:[]});
  const response=safeChatResponseMetadata(JSON.stringify({error:{code:marker,fields:{[marker]:marker}}}),400);
  assert.deepEqual(response,{status:400,errorCode:'OTHER',fieldKeys:['OTHER']});assert.equal(JSON.stringify(response).includes(marker),false);
  const request=safeChatRequestMetadata(JSON.stringify({[marker]:marker,text:marker,locale:'es',conversationId:'OTHER_UID'}),'EXPECTED_UID');
  assert.equal(request.locale,'es');assert.equal(request.conversationIdMatchesKnownUID,false);assert.equal(request.jsonKeys.includes('OTHER'),true);assert.equal(JSON.stringify(request).includes(marker),false);
});
test('essential-storage notice is acknowledged by a verified physical click before login, without storage injection',async()=>{
  const calls=[],browser={waitFor:async value=>calls.push({wait:value}),send:async(method,params)=>calls.push({method,params}),evaluate:async value=>{calls.push({evaluate:value});return{noticeVisible:true,visible:true,hit:true,x:100,y:200};}};
  assert.equal(await acknowledgeNecessaryCookieNotice(browser),true);
  assert.deepEqual(calls.filter(call=>call.method==='Input.dispatchMouseEvent').map(call=>call.params.type),['mouseMoved','mousePressed','mouseReleased']);
  assert.equal(calls.some(call=>call.evaluate?.includes("behavior:'instant'")),true);assert.equal(calls.some(call=>call.evaluate?.includes('localStorage')),false);
  assert.equal(calls.at(-1).wait,'!document.querySelector("#cookie-consent-banner")');
});
test('absent cookie notice needs no click and an obstructed acknowledgement is never bypassed',async()=>{
  for(const visible of [false,true]){
    const clicks=[],browser={waitFor:async()=>{},send:async(method,params)=>{if(method==='Input.dispatchMouseEvent')clicks.push(params);},evaluate:async()=>({noticeVisible:visible,visible:true,hit:false,x:100,y:200})};
    if(visible)await assert.rejects(acknowledgeNecessaryCookieNotice(browser),/COOKIE_ACKNOWLEDGEMENT_UNAVAILABLE/);else assert.equal(await acknowledgeNecessaryCookieNotice(browser),false);
    assert.deepEqual(clicks,[]);
  }
});
test('obstruction evidence cannot screenshot login or password UI',async()=>{
  let screenshots=0;const browser={evaluate:async()=>({authenticatedUi:false}),screenshot:async()=>{screenshots++;return Buffer.alloc(0);}};
  await assert.rejects(captureAuthenticatedOwnerObstruction(browser,'/unused/owner-send-obstructed.png'),/AUTHENTICATED_CAPTURE_REQUIRED/);assert.equal(screenshots,0);
});
test('authenticated obstruction evidence saves the requested image and geometry metadata only',async()=>{
  const directory=mkdtempSync(path.join(tmpdir(),'kraken-obstruction-test-'));let screenshots=0;
  try{
    const metadata={authenticatedUi:true,viewport:{width:1280,height:900},buttonRect:{left:100,top:200,width:44,height:44},hitElement:{tag:'aside',classes:['kr-cookie-notice']},knownOverlay:{selector:'.kr-cookie-notice'},formAncestors:[]};
    const browser={evaluate:async()=>metadata,screenshot:async()=>{screenshots++;return Buffer.from('SYNTHETIC_TEST_IMAGE');}},file=path.join(directory,'owner-send-obstructed.png');
    const result=await captureAuthenticatedOwnerObstruction(browser,file);
    assert.equal(result.captured,true);assert.equal(screenshots,1);assert.equal(existsSync(file),true);assert.deepEqual(JSON.parse(readFileSync(file.replace(/\.png$/,'.json'),'utf8')),metadata);
  }finally{rmSync(directory,{recursive:true,force:true});}
});
