import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {startChrome} from './helpers/chrome-cdp.mjs';

// Exercise the real React parent and form. Only identity/provider operations are
// replaced; a loading transition must not unmount and abort the live form.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const fixture=path.join(root,'tests/fixtures/dashboard-login-lifecycle.tsx');
const built=await build({entryPoints:[fixture],bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent',plugins:[{
 name:'local-auth-lifecycle-only',setup(build){
  build.onResolve({filter:/Auth(?:\.tsx)?$/},args=>path.resolve(args.resolveDir,args.path).replace(/\.tsx$/,'')===path.join(root,'components/Auth')?{path:path.join(root,'tests/fixtures/dashboard-auth-context.tsx')}:undefined);
  build.onResolve({filter:/firebase-client(?:\.ts)?$/},args=>path.resolve(args.resolveDir,args.path).replace(/\.ts$/,'')===path.join(root,'src/auth/firebase-client')?{path:'firebase-client',namespace:'local-auth-fixture'}:undefined);
  build.onResolve({filter:/^firebase\/auth$/},()=>({path:'firebase-auth',namespace:'local-auth-fixture'}));
  build.onLoad({filter:/.*/,namespace:'local-auth-fixture'},args=>({loader:'js',contents:args.path==='firebase-client'?'export const auth={currentUser:null};export const app={options:{}};export const chatTestBrowserConfig=null;export const chatProductionBrowserConfig=null;':`export const indexedDBLocalPersistence={};export const browserSessionPersistence={};export async function setPersistence(){};export function isSignInWithEmailLink(){return false};export function onIdTokenChanged(){return()=>{}};`}));
 },
}]});
const script=built.outputFiles[0].contents;
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,'http://localhost');
 if(url.pathname==='/fixture.js'){response.setHeader('Content-Type','application/javascript');response.end(script);return;}
 if(url.pathname==='/api/kraken-dashboard/access/config'){response.setHeader('Content-Type','application/json');response.end(JSON.stringify({data:{enabled:false}}));return;}
 if(url.pathname!=='/'){response.writeHead(404);response.end();return;}
 response.setHeader('Content-Type','text/html');response.end('<!doctype html><html><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await startChrome(),externalRequests=[],checks=[];
const evaluate=expression=>browser.evaluate(expression);
const render=async expression=>{await evaluate(expression);await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');};
try{
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
 browser.on('Fetch.requestPaused',event=>{if(event.request.url.startsWith(origin+'/'))void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{externalRequests.push(new URL(event.request.url).origin);void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 for(const admin of [true,false]){
  await browser.send('Page.navigate',{url:origin+'/?admin='+(admin?'1':'0')});
  await browser.waitFor('Boolean(window.__dashboardAuthLifecycle)');
  assert.equal(await evaluate('Boolean(document.querySelector("form"))'),false,'unresolved startup stays gated');checks.push({admin,check:'unresolved-startup-gated'});
  await render('window.__dashboardAuthLifecycle.setSession({user:null,loading:false,resolved:true});true');
  await browser.waitFor('Boolean(document.querySelector(".ka-google"))');
  await render(`(()=>{for(const[name,value]of[['email','fixture@example.test'],['password','Synthetic password']]){const input=document.querySelector('input[name="'+name+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}window.__authForm=document.querySelector('form');document.querySelector('.ka-google').click();return true;})()`);
  await browser.waitFor('window.__dashboardAuthLifecycle.stats().googleCalls===1');
  assert.equal(await evaluate('document.querySelector("form")===window.__authForm'),true,'Google loading preserves the actual React form node');
  assert.deepEqual(await evaluate('window.__dashboardAuthLifecycle.stats()'),{googleCalls:1,passwordCalls:0,googleAborts:0,navigationCalls:0,pending:true,signalAborted:false});
  assert.equal(await evaluate('document.querySelector("button[type=submit]").disabled'),true,'busy sign-in prevents duplicate submissions');checks.push({admin,check:'google-pending-preserves-form-and-signal'});
  await render('window.__dashboardAuthLifecycle.fail("auth/operation-not-allowed");true');
  await browser.waitFor('document.querySelector("[role=alert]")?.textContent===window.__dashboardAuthLifecycle.expected("unavailable")');
  assert.equal(await evaluate('document.querySelector("form")===window.__authForm'),true);
  assert.equal(await evaluate('document.querySelector("input[name=email]").value'),'fixture@example.test');
  assert.equal(await evaluate('document.querySelector("input[name=password]").value'),'Synthetic password');checks.push({admin,check:'google-provider-error-visible-and-fields-retained'});
  await render('document.querySelector("form").requestSubmit();true');
  await browser.waitFor('window.__dashboardAuthLifecycle.stats().passwordCalls===1');
  assert.equal(await evaluate('document.querySelector("form")===window.__authForm'),true,'password loading preserves the form');
  await render('window.__dashboardAuthLifecycle.fail("auth/invalid-credential");true');
  await browser.waitFor('document.querySelector("[role=alert]")?.textContent===window.__dashboardAuthLifecycle.expected("invalidCredentials")');
  assert.equal(await evaluate('document.querySelector("input[name=email]").value'),'fixture@example.test');
  assert.equal(await evaluate('document.querySelector("input[name=password]").value'),'Synthetic password');checks.push({admin,check:'password-error-visible-and-fields-retained'});
  await render('window.__dashboardAuthLifecycle.setSession({user:{uid:"synthetic-known-user",email:"fixture@example.test",emailVerified:true},loading:true,resolved:true});true');
  assert.equal(await evaluate('Boolean(document.querySelector("form"))'),false,'a known identity is gated while loading');checks.push({admin,check:'known-user-loading-gated'});
  await render('window.__dashboardAuthLifecycle.setSession({user:null,loading:true});true');
  assert.equal(await evaluate('Boolean(document.querySelector("form"))'),false,'missing optional resolved state fails closed');checks.push({admin,check:'unknown-resolution-loading-gated'});
 }
 assert.deepEqual(externalRequests,[],'the local fixture must never contact identity or data providers');
 console.log(JSON.stringify({pass:true,checks,externalRequests}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
