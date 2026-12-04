import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startChrome} from './helpers/chrome-cdp.mjs';

const approvedOrigin='https://kpfm-chat-test-20261203.vercel.app';
const emails={owner:'antonionadre2@gmail.com',customer:'antonionadre2+kraken-chat-test@gmail.com'};
const stages=new Set(['configuration','evidence-directory','customer-browser-start','owner-browser-start','viewports',
  ...['customer','owner'].flatMap(role=>['network','navigation','form','ready','cookie-notice','fill','submit','dashboard','token'].map(step=>role+'-login-'+step)),
  'capability-check','disable-customer-email','customer-open-chat','owner-inbox-row','customer-send','owner-unread-roundtrip','owner-open-thread','owner-receives-question','customer-close-chat','owner-send','customer-unread-roundtrip','customer-open-reply','customer-read-acknowledgement','owner-read-receipt','cross-account-denial','responsive-checks','evidence-write','cleanup-read-markers','cleanup-browsers','cleanup-complete']);
const categories=new Set(['assertion_failed','browser_condition_timeout','browser_command_timeout','browser_start_failed','browser_connection_closed','firebase_login_not_observed','configuration_rejected','filesystem_capacity','filesystem_permissions','filesystem_unavailable','browser_evaluation_failed','browser_runtime_failure','send_not_dispatched','send_button_unavailable','send_button_obstructed','cookie_acknowledgement_unavailable']);
let activeStage='configuration';
function progress(stage){if(!stages.has(stage))throw Error('INVALID_SAFE_TEST_STAGE');activeStage=stage;console.log(JSON.stringify({chatTestProgress:{stage}}));}
/** Classifies the failure without exposing expression, message, stack, or response. */
export function safeConnectedBrowserFailure(error,fallback='configuration'){
  if(stages.has(error?.chatTestDiagnostic?.stage)&&categories.has(error.chatTestDiagnostic.category))return{stage:error.chatTestDiagnostic.stage,category:error.chatTestDiagnostic.category};
  const message=typeof error?.message==='string'?error.message:'';
  const category=error?.code==='ERR_ASSERTION'?'assertion_failed':
    /^Browser condition did not become true:/.test(message)?'browser_condition_timeout':
    /^Chrome timeout:/.test(message)?'browser_command_timeout':
    /^(?:Chrome did not open|Chrome exited before startup)/.test(message)?'browser_start_failed':
    /^(?:Chrome connection closed|Browser closed)$/.test(message)?'browser_connection_closed':
    message==='REAL_FIREBASE_PASSWORD_LOGIN_NOT_OBSERVED'?'firebase_login_not_observed':
    message==='SEND_NOT_DISPATCHED'?'send_not_dispatched':message==='SEND_BUTTON_UNAVAILABLE'?'send_button_unavailable':message==='SEND_BUTTON_OBSTRUCTED'?'send_button_obstructed':
    message==='COOKIE_ACKNOWLEDGEMENT_UNAVAILABLE'?'cookie_acknowledgement_unavailable':
    /^(?:EXPLICIT_CONNECTED_TEST_OPT_IN_REQUIRED|APPROVED_TEST_ORIGIN_REQUIRED|PRIVATE_TEST_PASSWORD_REQUIRED)$/.test(message)?'configuration_rejected':
    error?.code==='ENOSPC'?'filesystem_capacity':error?.code==='EACCES'?'filesystem_permissions':error?.code==='ENOENT'?'filesystem_unavailable':
    error?.name==='TypeError'?'browser_evaluation_failed':'browser_runtime_failure';
  return{stage:stages.has(fallback)?fallback:'configuration',category};
}

export function connectedBrowserInputs(env){
  if(env.KRAKEN_CHAT_CONNECTED_BROWSER_TEST!=='true'||env.KRAKEN_CHAT_CONNECTED_ACK_WRITES!=='kraken-chat-test')throw Error('EXPLICIT_CONNECTED_TEST_OPT_IN_REQUIRED');
  if(env.KRAKEN_CHAT_TEST_ORIGIN!==approvedOrigin)throw Error('APPROVED_TEST_ORIGIN_REQUIRED');
  for(const key of ['KRAKEN_CHAT_TEST_OWNER_PASSWORD','KRAKEN_CHAT_TEST_CUSTOMER_PASSWORD'])if(typeof env[key]!=='string'||env[key].length<8)throw Error('PRIVATE_TEST_PASSWORD_REQUIRED');
  return{origin:approvedOrigin,ownerPassword:env.KRAKEN_CHAT_TEST_OWNER_PASSWORD,customerPassword:env.KRAKEN_CHAT_TEST_CUSTOMER_PASSWORD};
}

async function physicalClick(browser,point){
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
  await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});
  await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});
}
/** Ordinary acknowledgement of the essential-storage information notice. */
export async function acknowledgeNecessaryCookieNotice(browser){
  await browser.waitFor('document.documentElement.getAttribute("data-kraken-cookie-notice-ready")==="true"',15000);
  await browser.send('Page.bringToFront');
  const point=await browser.evaluate("(()=>{const banner=document.querySelector('#cookie-consent-banner');if(!banner||getComputedStyle(banner).display==='none'||getComputedStyle(banner).visibility==='hidden')return{noticeVisible:false};const button=document.querySelector('#cookie-btn-acknowledge');if(!button||button.disabled)return{noticeVisible:true};button.scrollIntoView({behavior:'instant',block:'center',inline:'center'});const r=button.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,top=document.elementFromPoint(x,y);return{noticeVisible:true,x,y,visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight,hit:top===button||button.contains(top)};})()");
  if(!point?.noticeVisible)return false;
  if(!point.visible||!point.hit||!Number.isFinite(point.x)||!Number.isFinite(point.y))throw Error('COOKIE_ACKNOWLEDGEMENT_UNAVAILABLE');
  await physicalClick(browser,point);
  await browser.waitFor('!document.querySelector("#cookie-consent-banner")');return true;
}

/** Real Firebase password login, never a fixture token or a personal browser profile. */
async function login(browser,{origin,email,password,owner}){
  const role=owner?'owner':'customer';
  let identity;const pending=new Set(),loginRequests=new Set();
  progress(role+'-login-network');
  await browser.send('Network.enable');
  browser.on('Network.responseReceived',event=>{
    if(!event.response?.url?.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?'))return;
    loginRequests.add(event.requestId);
  });
  browser.on('Network.loadingFinished',event=>{
    if(!loginRequests.delete(event.requestId))return;
    const task=browser.send('Network.getResponseBody',{requestId:event.requestId}).then(result=>{
      const json=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString():result.body);
      if(json.email?.toLowerCase()===email&&typeof json.idToken==='string'&&typeof json.localId==='string')identity={token:json.idToken,uid:json.localId};
    }).catch(()=>{}).finally(()=>pending.delete(task));pending.add(task);
  });
  // Starting at the destination lets the actual auth component retain /admin.
  progress(role+'-login-navigation');
  await browser.send('Page.navigate',{url:origin+(owner?'/es/admin?tab=messages':'/de/dashboard?chat=1')});
  progress(role+'-login-form');
  await browser.waitFor('Boolean(document.querySelector("form.ka-form input[name=email]"))',30000);
  progress(role+'-login-ready');
  await browser.waitFor('Boolean(document.querySelector("form.ka-form button[type=submit]")&&!document.querySelector("form.ka-form button[type=submit]").disabled)',30000);
  progress(role+'-login-cookie-notice');await acknowledgeNecessaryCookieNotice(browser);
  progress(role+'-login-fill');
  await browser.evaluate(`(()=>{for(const [name,value] of ${JSON.stringify([['email',email],['password',password]])}){const input=document.querySelector('form.ka-form input[name="'+name+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}return true;})()`);
  progress(role+'-login-submit');await browser.evaluate('document.querySelector("form.ka-form").requestSubmit();true');
  progress(role+'-login-dashboard');
  await browser.waitFor(owner?'Boolean(document.querySelector(".kr-chat-inbox"))':'Boolean(document.querySelector(".kr-chat-launcher"))',45000);
  progress(role+'-login-token');
  await Promise.allSettled([...pending]);
  if(!identity)throw Error('REAL_FIREBASE_PASSWORD_LOGIN_NOT_OBSERVED');
  return identity;
}

async function api(browser,identity,suffix,method='GET',body){
  const request={method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Authorization:'Bearer '+identity.token,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json','Idempotency-Key':'cloud-browser-'+crypto.randomUUID()})},...(body===undefined?{}:{body:JSON.stringify(body)})};
  return browser.evaluate(`(async()=>{${method==='GET'?'':"await fetch('/api/booking/config',{credentials:'same-origin',cache:'no-store',redirect:'error'});"}const response=await fetch(${JSON.stringify('/api/kraken-dashboard/chat'+suffix)},${JSON.stringify(request)});return{status:response.status,body:await response.json()};})()`);
}
const messageRequestCounters=new WeakMap();
const approvedJsonKeys=new Set(['conversationId','text','bookingId','replyToMessageId','locale','language','channel','author','ownerUid','uid','id','clientMessageId','isTest','idempotencyKey','body','query','authorization']);
const approvedErrorCodes=new Set(['INVALID_CHAT_INPUT','INVALID_CHAT_TEXT','INVALID_LOCALE','INVALID_IDEMPOTENCY_KEY','INVALID_CHAT_QUERY','JSON_REQUIRED','CSRF_REQUIRED','BODY_TOO_LARGE','CHAT_RATE_LIMIT','CHAT_HISTORY_PENDING','SESSION_REQUIRED','EMAIL_VERIFICATION_REQUIRED','CHAT_TEST_ONLY','CHAT_UNAVAILABLE','NOT_FOUND','FORBIDDEN','METHOD_NOT_ALLOWED','INVALID_REQUEST','CHAT_TEST_ACCOUNT_FORBIDDEN','UNAUTHORIZED']);
const approvedStatuses=new Set([200,400,401,403,404,409,413,415,429,500,502,503,504]);
const safeKeys=value=>[...new Set(Object.keys(value&&typeof value==='object'&&!Array.isArray(value)?value:{}).map(key=>approvedJsonKeys.has(key)?key:'OTHER'))].sort();
/** Only field names/types, locale classification and lengths; never input values. */
export function safeChatRequestMetadata(raw,expectedConversationId){
  let body;try{body=typeof raw==='string'?JSON.parse(raw):null;}catch{}
  const object=Boolean(body&&typeof body==='object'&&!Array.isArray(body)),valueTypes={};
  if(object)for(const [key,value] of Object.entries(body)){const safe=approvedJsonKeys.has(key)?key:'OTHER';valueTypes[safe]=value===null?'null':Array.isArray(value)?'array':typeof value;}
  return{jsonValid:object,jsonKeys:safeKeys(body),valueTypes,locale:['de','en','es','pt','it','fr'].includes(body?.locale)?body.locale:'OTHER',conversationIdMatchesKnownUID:typeof expectedConversationId==='string'&&body?.conversationId===expectedConversationId,textLength:typeof body?.text==='string'?body.text.length:0};
}
/** Error code/field keys only. A successful response's private message is not read. */
export function safeChatResponseMetadata(raw,status){
  const safeStatus=approvedStatuses.has(status)?status:'OTHER';let body;
  if(safeStatus!==200)try{body=typeof raw==='string'?JSON.parse(raw):null;}catch{}
  const error=body?.error;
  return{status:safeStatus,errorCode:safeStatus===200?null:approvedErrorCodes.has(error?.code)?error.code:'OTHER',fieldKeys:safeKeys(error?.fields)};
}
function messageRequests(browser){
  if(messageRequestCounters.has(browser))return messageRequestCounters.get(browser);
  const counter={count:0,requests:new Map(),expectedConversationId:undefined,stage:'configuration',onPostDiagnostic:()=>{}};messageRequestCounters.set(browser,counter);
  browser.on('Network.requestWillBeSent',event=>{try{
    const url=new URL(event.request?.url);if(event.request?.method!=='POST'||url.origin!==approvedOrigin||url.pathname!=='/api/kraken-dashboard/chat/messages')return;
    counter.count++;
    const record={stage:counter.stage,request:safeChatRequestMetadata(event.request.postData,counter.expectedConversationId),status:undefined,requestWork:null};counter.requests.set(event.requestId,record);
    if(typeof event.request.postData!=='string'&&event.request.hasPostData){const expected=counter.expectedConversationId;record.requestWork=browser.send('Network.getRequestPostData',{requestId:event.requestId}).then(result=>{record.request=safeChatRequestMetadata(result.postData,expected);}).catch(()=>{});}
  }catch{}});
  browser.on('Network.responseReceived',event=>{const record=counter.requests.get(event.requestId);if(record)record.status=event.response?.status;});
  browser.on('Network.loadingFinished',event=>{
    const record=counter.requests.get(event.requestId);if(!record)return;counter.requests.delete(event.requestId);
    void(async()=>{
      if(record.requestWork)await record.requestWork;
      let body;if(approvedStatuses.has(record.status)&&record.status!==200)try{const result=await browser.send('Network.getResponseBody',{requestId:event.requestId});body=result.base64Encoded?Buffer.from(result.body,'base64').toString():result.body;}catch{}
      counter.onPostDiagnostic({stage:stages.has(record.stage)?record.stage:'configuration',request:record.request,response:safeChatResponseMetadata(body,record.status)});
    })().catch(()=>{});
  });
  return counter;
}
const sendProbe=`(()=>{const form=document.querySelector('.kr-chat-composer'),input=document.querySelector('#kr-chat-input'),button=document.querySelector('.kr-chat-send');return{pendingCount:document.querySelectorAll('.kr-chat-message.pending').length,messageCount:document.querySelectorAll('.kr-chat-message:not(.pending)').length,pendingChars:[...document.querySelectorAll('.kr-chat-message.pending p')].reduce((sum,node)=>sum+(node.textContent?.length||0),0),inputChars:input?.value?.length||0,formValid:Boolean(form?.checkValidity()),sendDisabled:!button||button.disabled,noticePresent:Boolean(document.querySelector('.kr-chat-thread .kr-chat-notice')),errorPresent:Boolean(document.querySelector('.kr-chat-thread .kr-chat-error'))};})()`;
const ownerObstructionProbe=`(()=>{
  const authenticatedUi=Boolean(document.querySelector('.kr-chat-inbox')&&!document.querySelector('form.ka-form')&&!document.querySelector('input[type=password]'));
  if(!authenticatedUi)return{authenticatedUi:false};
  const number=value=>Number.isFinite(value)?Math.round(value*100)/100:0;
  const rect=node=>{const r=node?.getBoundingClientRect();return r?Object.fromEntries(['left','top','right','bottom','width','height'].map(key=>[key,number(r[key])])):null;};
  const info=node=>{if(!node)return null;const style=getComputedStyle(node);return{tag:node.tagName.toLowerCase(),classes:[...node.classList].filter(value=>/^[a-zA-Z_][a-zA-Z0-9_-]{0,79}$/.test(value)).slice(0,12),position:['static','relative','absolute','fixed','sticky'].includes(style.position)?style.position:'OTHER',zIndex:Number.isFinite(Number(style.zIndex))?Number(style.zIndex):'auto'};};
  const button=document.querySelector('.kr-chat-send'),r=button?.getBoundingClientRect(),x=r?r.left+r.width/2:0,y=r?r.top+r.height/2:0,top=document.elementFromPoint(x,y);
  const known=['#cookie-consent-banner','.kr-cookie-notice','.kai-assistant','.kai-assistant-launcher','.kai-launcher','.kai-launcher-pill','.kai-chat-launcher','.kr-chat-launcher','.kr-onboarding-backdrop','.kr-onboarding-tooltip','.menu-backdrop','dialog[open]'];
  let overlay=null;for(const selector of known){const node=top?.closest(selector);if(node){overlay={selector,...info(node),rect:rect(node)};break;}}
  const ancestors=[];for(let node=document.querySelector('.kr-chat-composer');node&&ancestors.length<12;node=node.parentElement){const style=getComputedStyle(node);ancestors.push({...info(node),rect:rect(node),clientHeight:node.clientHeight,scrollHeight:node.scrollHeight,scrollTop:number(node.scrollTop),clientWidth:node.clientWidth,scrollWidth:node.scrollWidth,scrollLeft:number(node.scrollLeft),overflowX:style.overflowX,overflowY:style.overflowY});}
  return{authenticatedUi,buttonRect:rect(button),point:{x:number(x),y:number(y)},viewport:{width:innerWidth,height:innerHeight,scrollX:number(scrollX),scrollY:number(scrollY),visualWidth:number(visualViewport?.width||innerWidth),visualHeight:number(visualViewport?.height||innerHeight)},hitElement:info(top),knownOverlay:overlay,formAncestors:ancestors};
})()`;
/** Screenshot only after owner login; never captures a login/password view. */
export async function captureAuthenticatedOwnerObstruction(browser,file){
  const metadata=await browser.evaluate(ownerObstructionProbe);
  if(metadata?.authenticatedUi!==true)throw Error('AUTHENTICATED_CAPTURE_REQUIRED');
  if(path.basename(file)!=='owner-send-obstructed.png')throw Error('INVALID_CAPTURE_TARGET');
  await mkdir(path.dirname(file),{recursive:true});await writeFile(file,await browser.screenshot());
  await writeFile(file.replace(/\.png$/,'.json'),JSON.stringify(metadata,null,2));
  return{stage:'owner-send',captured:true,screenshot:'owner-send-obstructed.png',...metadata};
}
/** Actual input and pointer events; no programmatic form submission for chat. */
export async function sendConnectedChat(browser,text,{observationMs=5000,expectedConversationId,ownerObstructionEvidencePath,onDispatch=()=>{},onDiagnostic=value=>console.log(JSON.stringify({chatTestSend:value})),onPostDiagnostic=value=>console.log(JSON.stringify({chatTestPost:value})),onObstructionDiagnostic=value=>console.log(JSON.stringify({chatTestObstruction:value}))}={}){
  const counter=messageRequests(browser),beforeRequests=counter.count;
  counter.expectedConversationId=expectedConversationId;counter.stage=activeStage;counter.onPostDiagnostic=onPostDiagnostic;
  let baseline,diagnostic,logged=false;
  const emit=()=>{
    if(logged)return;logged=true;
    const data=diagnostic||{},safe={stage:stages.has(activeStage)?activeStage:'configuration',messageChars:text.length};
    for(const key of ['pendingCount','messageCount','pendingChars','inputChars'])safe[key]=Number.isFinite(data[key])&&data[key]>=0?Math.floor(data[key]):0;
    for(const key of ['formValid','sendDisabled','noticePresent','errorPresent'])safe[key]=data[key]===true;
    safe.postRequests=Math.max(0,counter.count-beforeRequests);onDiagnostic(safe);
  };
  try{
    await browser.send('Network.enable');await browser.send('Page.bringToFront');
    await browser.waitFor('Boolean(document.querySelector("#kr-chat-input"))');
    await browser.evaluate("(()=>{const input=document.querySelector('#kr-chat-input');input.focus();input.select();return true;})()");
    await browser.send('Input.insertText',{text});
    await browser.waitFor(`Boolean(document.querySelector('.kr-chat-send')&&!document.querySelector('.kr-chat-send').disabled&&document.querySelector('#kr-chat-input')?.value.length===${text.length})`);
    baseline=await browser.evaluate(sendProbe);
    const point=await browser.evaluate("(()=>{const button=document.querySelector('.kr-chat-send');if(!button||button.disabled)return null;button.scrollIntoView({behavior:'instant',block:'center',inline:'center'});const r=button.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,style=getComputedStyle(button),top=document.elementFromPoint(x,y);return{x,y,visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&style.visibility!=='hidden'&&style.display!=='none',hit:top===button||button.contains(top)};})()");
    if(!point||!point.visible||!Number.isFinite(point.x)||!Number.isFinite(point.y))throw Error('SEND_BUTTON_UNAVAILABLE');
    if(!point.hit){
      if(activeStage==='owner-send'&&ownerObstructionEvidencePath)try{onObstructionDiagnostic(await captureAuthenticatedOwnerObstruction(browser,ownerObstructionEvidencePath));}catch(error){onObstructionDiagnostic({stage:'owner-send',captured:false,category:safeConnectedBrowserFailure(error,activeStage).category});}
      throw Error('SEND_BUTTON_OBSTRUCTED');
    }
    onDispatch(Date.now());await physicalClick(browser,point);
    const deadline=Date.now()+observationMs;let changed=false;
    do{
      diagnostic=await browser.evaluate(sendProbe);
      changed=counter.count>beforeRequests||diagnostic.pendingCount>baseline.pendingCount||diagnostic.messageCount>baseline.messageCount||baseline.inputChars>0&&diagnostic.inputChars===0||diagnostic.errorPresent&&!baseline.errorPresent||diagnostic.noticePresent&&!baseline.noticePresent;
      if(changed||Date.now()>=deadline)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }while(true);
    emit();if(!changed)throw Error('SEND_NOT_DISPATCHED');
    return{postRequests:Math.max(0,counter.count-beforeRequests),clientStateChanged:changed};
  }catch(error){if(!diagnostic)try{diagnostic=await browser.evaluate(sendProbe);}catch{}emit();throw error;}
}
async function run(){
  progress('configuration');
  const options=connectedBrowserInputs(process.env);
  if(process.argv.includes('--check-config')){console.log(JSON.stringify({testOnly:true,configurationValid:true,browserStarted:false}));return;}
  const output=path.resolve(process.env.KRAKEN_CHAT_TEST_EVIDENCE||'../chat-connected-test-evidence');
  progress('evidence-directory');
  await mkdir(output,{recursive:true});
  const report={testOnly:true,provider:'Firebase cloud TEST',origin:options.origin,tests:[],emailDeliveryTriggered:false};
  let customer,owner,customerIdentity,ownerIdentity;
  try{
    progress('customer-browser-start');customer=await startChrome();
    progress('owner-browser-start');owner=await startChrome();
    progress('viewports');
    await customer.viewport(375,812);await owner.viewport(1280,900);
    customerIdentity=await login(customer,{origin:options.origin,email:emails.customer,password:options.customerPassword,owner:false});
    ownerIdentity=await login(owner,{origin:options.origin,email:emails.owner,password:options.ownerPassword,owner:true});
    assert.notEqual(customerIdentity.uid,ownerIdentity.uid,'Two distinct TEST identities');
    report.tests.push('Real email/password login in two isolated browser profiles');
    progress('capability-check');
    const capability=await api(customer,customerIdentity,'/config');assert.equal(capability.status,200);assert.equal(capability.body.data.projectId,'kraken-chat-test');assert.equal(capability.body.data.origin,approvedOrigin);
    // Disable customer notification delivery before adding test text. Do not call
    // maintenance or change owner/provider settings; email proof is a separate run.
    progress('disable-customer-email');const preferences=await api(customer,customerIdentity,'/preferences','PATCH',{emailNotifications:false});assert.equal(preferences.status,200);assert.equal(preferences.body.data.emailNotifications,false);
    progress('customer-open-chat');
    if(!await customer.evaluate('Boolean(document.querySelector("#kr-chat-input"))'))await customer.evaluate('document.querySelector(".kr-chat-launcher").click();true');
    await customer.waitFor('Boolean(document.querySelector("#kr-chat-input"))');
    const marker='TEST connected '+Date.now(),question=marker+' customer',reply=marker+' owner';
    // Outside business hours an automatic response becomes lastText. Locate the
    // actual customer identity and require its real unread badge instead.
    const ownerRow="[...document.querySelectorAll('.kr-chat-inbox-row')].find(row=>row.querySelector('strong')?.textContent?.trim()==='Kraken TEST Customer')";
    progress('owner-inbox-row');
    await owner.waitFor(`Boolean(${ownerRow})`,30000);
    const unreadBefore=await owner.evaluate(`Number((${ownerRow})?.querySelector('.kr-chat-unread-dot')?.getAttribute('aria-label')?.replace(/[^0-9]/g,''))||0`);
    const customerInputStarted=Date.now();let customerSendStarted;
    progress('customer-send');await sendConnectedChat(customer,question,{expectedConversationId:customerIdentity.uid,onDispatch:stamp=>{customerSendStarted=stamp;}});
    progress('owner-unread-roundtrip');
    await owner.waitFor(`(()=>{const row=${ownerRow};return Number(row?.querySelector('.kr-chat-unread-dot')?.getAttribute('aria-label')?.replace(/[^0-9]/g,''))>${unreadBefore};})()`,30000);
    const customerToOwnerMs=Date.now()-customerSendStarted,customerInputToOwnerMs=Date.now()-customerInputStarted;
    report.tests.push('Owner Firestore inbox unread badge on the TEST customer row');
    progress('owner-open-thread');await owner.evaluate(`(${ownerRow}).click();true`);
    progress('owner-receives-question');
    await owner.waitFor(`Boolean(document.querySelector('.kr-chat-log')?.innerText.includes(${JSON.stringify(question)}))`,30000);
    report.tests.push('Customer Web message arrives in owner Firestore subscription');
    // The real server must retain the source message identity, not a client-supplied quote.
    await owner.evaluate(`(()=>{const row=[...document.querySelectorAll('.kr-chat-message')].find(article=>article.querySelector('p')?.textContent===${JSON.stringify(question)});row.querySelector('button[aria-label="Responder"]').click();return true;})()`);
    await owner.waitFor('Boolean(document.querySelector(".kr-chat-reply-preview"))');
    progress('customer-close-chat');
    await customer.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.waitFor('!document.querySelector("dialog.kr-chat-dialog")');
    const ownerInputStarted=Date.now();let ownerSendStarted;
    progress('owner-send');await sendConnectedChat(owner,reply,{expectedConversationId:customerIdentity.uid,onDispatch:stamp=>{ownerSendStarted=stamp;},ownerObstructionEvidencePath:path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../../chat-connected-test-2026-12-03/qa/owner-send-obstructed.png')});
    progress('customer-unread-roundtrip');
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-launcher .kr-chat-badge"))',30000);
    report.realtimeObservation={clock:'real',provider:'Firebase cloud TEST',measurement:'send pointer interaction through peer Firestore unread badge rendering',customerToOwnerMs,ownerToCustomerMs:Date.now()-ownerSendStarted,inputPreparationIncludedSeparately:{customerToOwnerMs:customerInputToOwnerMs,ownerToCustomerMs:Date.now()-ownerInputStarted}};
    report.realtimeObservation.bothUnderTwoSeconds=report.realtimeObservation.customerToOwnerMs<2000&&report.realtimeObservation.ownerToCustomerMs<2000;
    progress('customer-open-reply');await customer.evaluate('document.querySelector(".kr-chat-launcher").click();true');
    await customer.send('Page.bringToFront');
    await customer.waitFor(`Boolean(document.querySelector('.kr-chat-log')?.innerText.includes(${JSON.stringify(reply)}))`,30000);
    await customer.evaluate('window.dispatchEvent(new Event("focus"));true');
    progress('customer-read-acknowledgement');
    await customer.waitFor('!document.querySelector(".kr-chat-launcher .kr-chat-badge")',30000);
    progress('owner-read-receipt');
    await owner.waitFor(`(()=>{const message=[...document.querySelectorAll('.kr-chat-message.own')].find(article=>article.querySelector('p')?.textContent?.includes(${JSON.stringify(reply)}));return Boolean(message?.querySelector('footer')?.textContent?.includes('Visto'));})()`,30000);
    report.tests.push('Owner reply, unread badge and visible read acknowledgement');
    const quotedState=await api(owner,ownerIdentity,'?conversationId='+encodeURIComponent(customerIdentity.uid));
    const actualReply=quotedState.body?.data?.messages?.find(row=>row.text===reply);
    assert.equal(actualReply?.replyTo?.text,question);assert.equal(actualReply?.replyTo?.author,'customer');
    report.tests.push('Quoted reply references the customer message in the actual TEST server');
    progress('cross-account-denial');const forbidden=await api(customer,customerIdentity,'?conversationId=connected-test-other-account');assert.equal(forbidden.status,404);
    report.tests.push('Another conversation is denied by the actual server');
    progress('responsive-checks');await customer.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await customer.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'),true);
    assert.equal(await customer.evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
    progress('evidence-write');await writeFile(path.join(output,'customer-de-375.png'),await customer.screenshot());
    await writeFile(path.join(output,'owner-es-1280.png'),await owner.screenshot());
    report.tests.push('375 px, 1280 px and reduced motion');report.success=true;
    report.preferencesLeft={customerEmailNotifications:false};
    await writeFile(path.join(output,'connected-browser-results.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  }catch(error){throw Object.assign(new Error('CONNECTED_BROWSER_FAILURE'),{chatTestDiagnostic:safeConnectedBrowserFailure(error,activeStage)});
  }finally{
    // The test does not run a mail worker. Mark any text created by this run read
    // before a later, separately authorised mail test claims due jobs.
    progress('cleanup-read-markers');
    if(customer&&owner&&customerIdentity&&ownerIdentity){
      for(const [browser,identity] of [[customer,customerIdentity],[owner,ownerIdentity]]){
        try{const state=await api(browser,identity,'?conversationId='+encodeURIComponent(customerIdentity.uid));const conversation=state.body?.data?.conversations?.find(row=>row.id===customerIdentity.uid);if(state.status===200&&conversation)await api(browser,identity,'/read','POST',{conversationId:customerIdentity.uid,sequence:conversation.lastSequence});}catch{}
      }
    }
    progress('cleanup-browsers');await Promise.allSettled([customer,owner].filter(Boolean).map(browser=>browser.close()));
    progress('cleanup-complete');
  }
}
function finishStandalone(code){
  process.exitCode=code;
  // Isolated test only: CDP/WebSocket/Chrome handles must not keep an already
  // completed run alive. Cleanup has been awaited; no user browser is touched.
  setTimeout(()=>process.exit(code),1500).unref();
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.KRAKEN_CHAT_CONNECTED_BROWSER_TEST==='true')run().then(()=>finishStandalone(0)).catch(error=>{console.error(JSON.stringify({chatTestFailed:safeConnectedBrowserFailure(error,activeStage)}));finishStandalone(1);});
  else console.log('Connected cloud browser test skipped; requires explicit TEST opt-in and private TEST passwords.');
}
