import assert from 'node:assert/strict';
import http from 'node:http';
import {writeFile} from 'node:fs/promises';
import {createServer as createViteServer} from 'vite';
import react from '@vitejs/plugin-react';
import {startChrome} from './helpers/chrome-cdp.mjs';
const vite=await createViteServer({configFile:false,root:process.cwd(),server:{middlewareMode:true,hmr:false},plugins:[react()],appType:'custom'});
const server=http.createServer(async(req,res)=>{if(req.url?.startsWith('/__production_chat_gate')){res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml(req.url,'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/fixtures/chat-production-gate.tsx"></script></body></html>'));}else vite.middlewares(req,res,()=>{res.statusCode=404;res.end();});});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,browser=await startChrome(),results=[],external=[];
try{
  browser.on('Fetch.requestPaused',event=>{const url=new URL(event.request.url);if(url.origin===origin)void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{external.push(url.origin);void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
  await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  for(const [width,height]of[[375,812],[1280,900]]){
    await browser.viewport(width,height);await browser.send('Page.navigate',{url:origin+'/__production_chat_gate'});await browser.waitFor("Boolean(window.__productionChatGate&&document.querySelector('#draft'))");
    await browser.evaluate("window.__draftNode=document.querySelector('#draft');const input=window.__draftNode;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Keep this draft');input.dispatchEvent(new Event('input',{bubbles:true}));true");
    assert.deepEqual(await browser.evaluate('({...window.__productionChatGate.calls})'),{loads:0,listeners:0,unsubscribes:0,media:0,mounts:1});
    assert.equal(await browser.evaluate("document.querySelector('#chat-status').textContent"),'inactive');
    await browser.evaluate('window.__productionChatGate.enable();true');await browser.waitFor("document.querySelector('#chat-status').textContent==='active'&&window.__productionChatGate.calls.loads===1");
    assert.equal(await browser.evaluate("document.querySelector('#draft')===window.__draftNode&&document.querySelector('#draft').value==='Keep this draft'&&window.__productionChatGate.calls.mounts===1"),true);
    assert.equal(await browser.evaluate("document.body.innerText.includes('TEST')"),false);
    await browser.evaluate('window.__productionChatGate.disable();true');await browser.waitFor("document.querySelector('#chat-status').textContent==='inactive'&&window.__productionChatGate.calls.unsubscribes===1");
    assert.equal(await browser.evaluate("document.querySelector('#draft')===window.__draftNode&&document.querySelector('#draft').value==='Keep this draft'&&!document.body.classList.contains('kraken-live-chat-active')"),true);
    results.push({width,height,zeroRequestsBeforeReady:true,dashboardDraftPreserved:true,childNeverRemounted:true,subscriptionsCleaned:true,productionHasNoTestBranding:true});
  }
  assert.deepEqual(external,[]);
  const report={passed:true,results,externalRequests:external.length};
  if(process.env.KRAKEN_CHAT_GATE_EVIDENCE)await writeFile(process.env.KRAKEN_CHAT_GATE_EVIDENCE,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}finally{await browser.close();await vite.close();await new Promise(resolve=>server.close(resolve));}
