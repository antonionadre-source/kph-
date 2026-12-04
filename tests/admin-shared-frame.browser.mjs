// The real owner shell, page content and chat share one synthetic local session.
// Only the injected data/client are fixtures. No account/provider calls are made.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {startChrome} from './helpers/chrome-cdp.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidence=process.env.KRAKEN_SHARED_FRAME_EVIDENCE;
const built=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
 import React,{useState}from'react';import{createRoot}from'react-dom/client';
 import{I18nProvider}from'./i18n';import{ACCOUNT_LOCALES,loadAccountLocale}from'./components/account/account-locale';
 import DashboardShell from'./components/account/DashboardShell';import{ChatProvider}from'./components/account/chat/ChatProvider';
 if(location.hostname!=='127.0.0.1')throw Error('LOCAL_SHARED_FRAME_REQUIRED');
 await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
 const stamp=new Date().toISOString(),uid='shared-frame-client';
 const conversation={id:uid,ownerUid:uid,name:'Synthetic client',locale:'es',lastText:'Mensaje sintético de cliente',updatedAt:stamp,lastSequence:1,customerReadSequence:1,adminReadSequence:1,unreadCustomer:0,unreadAdmin:0,needsReply:false,isTest:false,emailNotifications:true,customerMessageCount:1,adminMessageCount:0,customerReadAdminCount:0,adminReadCustomerCount:1,historyImported:true};
 const message={id:'m_000000000001',conversationId:uid,ownerUid:uid,author:'customer',text:'Mensaje sintético de cliente',bookingId:null,createdAt:stamp,sequence:1,channel:'Web',locale:'es',isTest:false,customerMessageCount:1,adminMessageCount:0};
 const data={session:{uid:'synthetic-shared-frame-owner',role:'admin',name:'Synthetic owner',email:'owner@example.test',locale:'es'},customers:[{id:uid,name:'Synthetic client',email:'client@example.test',phone:'',locale:'es',isTest:false}],properties:[],bookings:[],messages:[],audit:[],contactEnquiries:[],capabilities:{allowedCheckoutOrigins:[],messages:true,emailReplies:false,payments:false,refunds:false}};
 const state=id=>({conversations:[conversation],messages:id?[message]:[],settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:true},hasMore:false,nextBefore:null});
 const forbidden=async()=>{throw Error('Fixture forbids data mutations');};
 const client={isTest:false,load:async id=>state(id),send:forbidden,read:async()=>conversation,preferences:forbidden,settings:forbidden,subscribe(id,onChange){queueMicrotask(()=>onChange({conversations:[conversation],...(id?{messages:[message]}:{})}));return()=>{};},media:{config:async()=>({enabled:false,maxBytes:10485760,maxFiles:8,monthlyLimit:50})}};
 const gateway=new Proxy({mode:'test'},{get(target,key){return key in target?target[key]:forbidden;}});
 function App(){const[tab,setTab]=useState('today');const navigate=route=>{const url=new URL(route,location.origin);setTab(url.searchParams.get('tab')||'today');};window.__sharedFrame={tab,setTab};return <I18nProvider initialLanguage="es"><div className="kr-account"><ChatProvider data={data} client={client} admin><DashboardShell data={data} gateway={gateway} tab={tab} admin connectedMessages onNavigate={navigate} onSignOut={forbidden} refresh={async()=>{}} notify={()=>{}}/></ChatProvider></div><footer id="fixture-footer">Kraken · Shared frame fixture footer</footer></I18nProvider>;}
 createRoot(document.getElementById('root')).render(<App/>);
 `},outfile:'fixture.js',bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',plugins:[{name:'shared-frame-static-urls',setup(builder){builder.onResolve({filter:/^\//},args=>args.kind==='url-token'?{path:args.path,external:true}:undefined);}}]});
const js=built.outputFiles.find(file=>file.path.endsWith('.js')).contents;
const css=built.outputFiles.find(file=>file.path.endsWith('.css'))?.contents||Buffer.from('');
const publicRoot=path.join(root,'public');let mutationRequests=0;
const server=http.createServer(async(req,res)=>{
 if(req.method!=='GET'){mutationRequests++;res.writeHead(405);res.end();return;}
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
 if(url.pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
 if(url.pathname==='/'){
  res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';connect-src 'none';img-src 'self' data:;font-src 'self';object-src 'none'");
  res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:0}#fixture-footer{min-height:80px;padding:20px;box-sizing:border-box;background:#062b49;color:white}</style></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');return;
 }
 const file=path.resolve(publicRoot,'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(publicRoot+path.sep)){res.writeHead(404);res.end();return;}
 try{const bytes=await readFile(file);res.setHeader('Content-Type',/\.webp$/.test(file)?'image/webp':/\.png$/.test(file)?'image/png':/\.woff2$/.test(file)?'font/woff2':'application/octet-stream');res.end(bytes);}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,browser=await startChrome(),external=[],errors=[],results=[];
const frame=()=>browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
async function capture(name){if(evidence){await mkdir(evidence,{recursive:true});await writeFile(path.join(evidence,name+'.png'),await browser.screenshot());}}
async function shellState(){return browser.evaluate(`(()=>{const box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,display:getComputedStyle(e).display}},shell=document.querySelector('.admin-shell'),content=document.querySelector('.admin-content'),sidebar=document.querySelector('.sidebar'),mobile=document.querySelector('.admin-mobile-header'),footer=document.getElementById('fixture-footer');return{shellClass:shell.className,grid:getComputedStyle(shell).gridTemplateColumns,bodyOverflow:getComputedStyle(document.body).overflowY,bodyClass:document.body.className,contentPadding:getComputedStyle(content).padding,background:getComputedStyle(document.querySelector('.kr-account')).backgroundColor,logo:sidebar.querySelector('.brand img').getAttribute('src'),nav:[...sidebar.querySelectorAll('nav button')].map(e=>e.textContent.trim()),profile:sidebar.querySelector('.sidebar-profile').textContent.trim(),language:sidebar.querySelector('.account-language').value,calendar:!!sidebar.querySelector('.mini-calendar'),sidebar:box(sidebar),mobile:box(mobile),pageHeading:!!document.querySelector('.admin-page-heading'),footer:box(footer),scrollWidth:document.documentElement.scrollWidth,width:innerWidth,scrollHeight:document.documentElement.scrollHeight}})()`);}
try{
 browser.on('Runtime.exceptionThrown',event=>errors.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text));
 browser.on('Fetch.requestPaused',event=>{if(new URL(event.request.url).origin===origin&&event.request.method==='GET')void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{external.push({method:event.request.method,url:event.request.url});void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 for(const[width,height]of[[375,812],[1280,900]]){
  await browser.viewport(width,height);await browser.send('Page.navigate',{url:origin+'/'});
  await browser.waitFor('Boolean(document.querySelector(".admin-page-heading")&&window.__sharedFrame)');await frame();
  const today=await shellState();assert.equal(today.scrollWidth,width);assert.equal(today.calendar,true);assert.equal(today.pageHeading,true);assert.ok(today.nav.includes('Consultas de Contacto'));
  await capture('today-'+width);
  await browser.evaluate(`document.querySelectorAll('.sidebar nav button')[5].click()`);
  await browser.waitFor('window.__sharedFrame.tab==="messages"&&Boolean(document.querySelector(".kr-chat-inbox-row"))');await frame();
  const messages=await shellState();
  for(const key of['shellClass','grid','bodyOverflow','bodyClass','contentPadding','background','logo','nav','profile','language','calendar','sidebar','mobile','pageHeading'])assert.deepEqual(messages[key],today[key],width+': shared chrome '+key);
  assert.equal(messages.scrollWidth,width,width+': Messages has no horizontal overflow');
  assert.equal(await browser.evaluate('Boolean(document.querySelector(".messages-rail,.is-messages-shell"))'),false);
  assert.ok(!messages.bodyClass.includes('kraken-messages-shell-active'));
  assert.notEqual(messages.bodyOverflow,'hidden');assert.notEqual(messages.footer.display,'none');assert.ok(messages.footer.height>=80);
  await capture('messages-list-'+width);
  await browser.evaluate(`document.querySelector('.kr-chat-inbox-row').click()`);
  await browser.waitFor('Boolean(document.querySelector(".kr-chat-inbox.has-selection .kr-chat-thread"))');await frame();
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth'),width);
  assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector('.kr-chat-inbox-detail')).display`),'flex');
  await browser.evaluate(`document.querySelector('.kr-chat-inbox').scrollIntoView({block:'center'})`);await frame();await capture('messages-thread-'+width);
  if(width<768){
   await browser.evaluate(`document.querySelector('.kr-chat-mobile-back').click()`);await browser.waitFor('!document.querySelector(".kr-chat-inbox.has-selection")');
   assert.notEqual(await browser.evaluate(`getComputedStyle(document.querySelector('.kr-chat-inbox-list')).display`),'none','mobile back returns to list');
   await browser.evaluate(`window.scrollTo(0,0);document.querySelector('.admin-mobile-header button[aria-controls]').click()`);await frame();
   assert.equal(await browser.evaluate('Boolean(document.querySelector(".sidebar.open"))'),true,'Messages retains normal mobile menu');
   assert.deepEqual(await browser.evaluate(`[...document.querySelectorAll('.sidebar nav button')].map(e=>e.textContent.trim())`),today.nav);
   await capture('messages-mobile-menu-'+width);
  }
  await browser.evaluate(`document.getElementById('fixture-footer').scrollIntoView()`);await frame();
  assert.ok(await browser.evaluate('document.getElementById("fixture-footer").getBoundingClientRect().top<innerHeight'),'footer remains reachable through normal page scrolling');
  results.push({width,height,sharedFrame:true,nav:messages.nav,footerReachable:true,mobileBack:width<768,today,messages});
 }
 // Ordinary page scrolling must still reveal the embedded composer in short
 // landscape/keyboard-sized viewports without replacing the surrounding frame.
 await browser.viewport(375,812);await browser.send('Page.navigate',{url:origin+'/'});
 await browser.waitFor('Boolean(document.querySelector(".admin-page-heading")&&window.__sharedFrame)');
 await browser.evaluate('window.__sharedFrame.setTab("messages")');await browser.waitFor('Boolean(document.querySelector(".kr-chat-inbox-row"))');
 await browser.evaluate('document.querySelector(".kr-chat-inbox-row").click()');await browser.waitFor('Boolean(document.querySelector(".kr-chat-inbox.has-selection .kr-chat-compose-row textarea"))');
 const draft='Borrador para revisar la mudanza.\nConservar al girar el teléfono.';
 await browser.evaluate(`(()=>{const field=document.querySelector('.kr-chat-compose-row textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,${JSON.stringify(draft)});field.dispatchEvent(new Event('input',{bubbles:true}));})()`);await frame();
 for(const[width,height]of[[844,390],[375,320],[375,812]]){
  await browser.viewport(width,height);await frame();
  await browser.evaluate(`(()=>{const field=document.querySelector('.kr-chat-compose-row textarea');field.focus();field.scrollIntoView({block:'center'});})()`);await frame();
  const state=await browser.evaluate(`(()=>{const field=document.querySelector('.kr-chat-compose-row textarea'),send=document.querySelector('.kr-chat-compose-row button[type=submit]'),box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right}};return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,draft:field.value,field:box(field),send:box(send),sendDisabled:send.disabled,bodyOverflow:getComputedStyle(document.body).overflowY,bodyClass:document.body.className,header:!!document.querySelector('.admin-mobile-header'),sidebar:!!document.querySelector('.sidebar'),density:document.querySelector('.kr-chat-thread').dataset.viewportDensity||'normal'}})()`);
  assert.equal(state.draft,draft,`${width}x${height}: draft survives resize`);
  assert.equal(state.scrollWidth,width);assert.notEqual(state.bodyOverflow,'hidden');assert.ok(!state.bodyClass.includes('kraken-messages-shell-active'));
  for(const key of['field','send']){assert.ok(state[key].y>=-.5&&state[key].bottom<=height+.5,`${width}x${height}: ${key} is reachable in the visible viewport`);assert.ok(state[key].x>=-.5&&state[key].right<=width+.5);}
  assert.equal(state.sendDisabled,false);assert.equal(state.header,true);assert.equal(state.sidebar,true);
  await capture(`messages-focus-${width}x${height}`);results.push({width,height,selectedThread:true,resizePreservesDraft:true,composerReachable:true,...state});
 }
 assert.deepEqual(external,[]);assert.equal(mutationRequests,0);assert.deepEqual(errors,[]);
 const report={passed:true,results,externalRequests:0,mutations:0,runtimeErrors:errors};
 if(evidence)await writeFile(path.join(evidence,'admin-shared-frame.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
