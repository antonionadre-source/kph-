// Actual AccountDashboard + DashboardShell; only identity/data/provider boundaries
// are replaced. No real account, Firebase, message or payment operation is used.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {startChrome} from './helpers/chrome-cdp.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const baseline=process.env.KRAKEN_CHAT_OWNER_BASELINE==='1';
const mocks={
 firebase:`const environment=new URLSearchParams(location.search).get('environment');export const auth={currentUser:null};export const app={options:{}};const config={enabled:true,environment};export const chatTestBrowserConfig=environment==='test'?config:null;export const chatProductionBrowserConfig=environment==='production'?config:null;`,
 gateway:`export function createConnectedDashboardGateway(){return{mode:'live',load:async()=>{window.__chatRouting.loads++;return window.__chatRouting.snapshot;},signOut:async()=>{throw Error('Fixture prohibits sign out');}}}`,
 boundary:`import React,{useEffect} from 'react';export function ConnectedChatTestBoundary({data,admin,children}){useEffect(()=>{window.__chatRouting.boundaries.push({uid:data.session.uid,admin});},[]);return <div className="fixture-chat-boundary" data-admin={String(admin)}>{children}</div>;}`,
 authSdk:`export const indexedDBLocalPersistence={};export const browserSessionPersistence={};export async function setPersistence(){};export function isSignInWithEmailLink(){return false};export function onIdTokenChanged(){return()=>{}};`,
};
const bundled=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
 import React from 'react';import{createRoot}from'react-dom/client';
 import{I18nProvider}from'./i18n';import{ACCOUNT_LOCALES,loadAccountLocale}from'./components/account/account-locale';
 import AccountDashboard from'./components/account/AccountDashboard';
 import{RegressionAuthContext}from'./tests/fixtures/dashboard-auth-context';import{auth}from'./src/auth/firebase-client';
 if(location.hostname!=='127.0.0.1')throw Error('LOCAL_FIXTURE_REQUIRED');
 await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
 const params=new URLSearchParams(location.search),role=params.get('role')||'admin',adminRoute=params.get('admin')==='1';
 const user={uid:'synthetic-'+role,email:role+'@example.test',displayName:'Synthetic '+role,emailVerified:true,getIdToken:async()=>'synthetic-token-never-sent'};auth.currentUser=user;
 const snapshot={session:{uid:user.uid,role,name:user.displayName,email:user.email,locale:'es'},customers:[],properties:[],bookings:[],messages:[],audit:[],contactEnquiries:[],capabilities:{invoices:false,allowedCheckoutOrigins:[],messages:true,emailReplies:false,payments:false,refunds:false}};
 window.__chatRouting={snapshot,loads:0,boundaries:[],navigations:[]};
 const session={user,loading:false,resolved:true,logout:async()=>{throw Error('No provider operations in fixture');}};
 createRoot(document.getElementById('root')).render(<I18nProvider initialLanguage="es"><RegressionAuthContext.Provider value={session}><AccountDashboard admin={adminRoute} onNavigate={path=>window.__chatRouting.navigations.push(path)}/></RegressionAuthContext.Provider></I18nProvider>);
 `},outfile:'fixture.js',bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',plugins:[{name:'local-owner-routing',setup(builder){
 const replaces=[['components/Auth','auth-context'],['src/auth/firebase-client','firebase'],['src/dashboard/connected','gateway'],['components/account/chat/ConnectedChatTestBoundary','boundary']];
 builder.onResolve({filter:/.*/},args=>{
  if(args.path==='firebase/auth')return{path:'authSdk',namespace:'owner-fixture'};
  if(!args.path.startsWith('.'))return;
  const resolved=path.resolve(args.resolveDir,args.path).replace(/\.(?:tsx?|jsx?)$/,'');
  const match=replaces.find(([name])=>resolved===path.join(root,name));
  return match?match[1]==='auth-context'?{path:path.join(root,'tests/fixtures/dashboard-auth-context.tsx')}:{path:match[1],namespace:'owner-fixture'}:undefined;
 });
 builder.onLoad({filter:/.*/,namespace:'owner-fixture'},args=>({loader:'tsx',contents:mocks[args.path],resolveDir:root}));
 if(baseline)builder.onLoad({filter:/AccountDashboard\.tsx$/},async args=>({loader:'tsx',contents:(await readFile(args.path,'utf8')).replace('Boolean(chatTestBrowserConfig||chatProductionBrowserConfig)','Boolean(chatTestBrowserConfig)')}));
}}]});
const script=bundled.outputFiles[0].contents;
const server=http.createServer((req,res)=>{
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','application/javascript');res.end(script);return;}
 if(url.pathname!=='/'){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'self' data:");
 res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,browser=await startChrome(),checks=[],external=[];
try{
 browser.on('Fetch.requestPaused',event=>{if(new URL(event.request.url).origin===origin&&event.request.method==='GET')void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{external.push({method:event.request.method,url:event.request.url});void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 for(const width of[375,1280])for(const environment of['production','test'])for(const[role,admin]of[['admin',false],['customer',false],['admin',true]]){
  await browser.viewport(width,900);await browser.send('Page.navigate',{url:origin+'/?'+new URLSearchParams({environment,role,admin:admin?'1':'0'})});
  await browser.waitFor('window.__chatRouting?.loads===1&&Boolean(document.querySelector("#account-main"))');
  await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const state=await browser.evaluate(`({boundaries:window.__chatRouting.boundaries,ownerLinks:[...document.querySelectorAll('.owner-personal-messages a')].map(a=>a.getAttribute('href'))})`);
  const personalOwner=role==='admin'&&!admin;
  if(personalOwner){
   assert.deepEqual(state.boundaries,[],`${environment} owner personal area must not mount a false customer conversation`);
   assert.deepEqual(state.ownerLinks,['/es/admin?tab=messages']);
   await browser.evaluate(`document.querySelector('.owner-personal-messages a').click()`);
   assert.deepEqual(await browser.evaluate('window.__chatRouting.navigations'),['/admin?tab=messages']);
  }else{
   assert.deepEqual(state.ownerLinks,[]);
   assert.deepEqual(state.boundaries,[{uid:'synthetic-'+role,admin}],`${environment}: actual route identity must be retained`);
  }
  checks.push({environment,role,adminRoute:admin,width,personalOwner,passed:true});
 }
 assert.deepEqual(external,[],'local routing check must not contact account/data services');
 const result={passed:true,checks,externalRequests:0,liveMutations:0};
 if(process.env.KRAKEN_CHAT_ROUTING_EVIDENCE)await writeFile(process.env.KRAKEN_CHAT_ROUTING_EVIDENCE,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
