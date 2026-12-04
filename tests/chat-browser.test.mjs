import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startChrome} from './helpers/chrome-cdp.mjs';

const enabled=process.env.KRAKEN_CHAT_BROWSER_TEST==='true';
test('two isolated TEST browsers: live message, unread/read, booking context, offline manual retry and cross-account API denial',{skip:!enabled?'Requires the isolated chat TEST server on port4339.':false,timeout:90000},async()=>{
  const customer=await startChrome(),owner=await startChrome(),errors=[];
  for(const browser of[customer,owner])browser.on('Runtime.exceptionThrown',event=>errors.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text));
  const output=path.resolve(process.env.CHAT_QA_OUTPUT||'../../live-chat-phase1-2026-12-03/captures');await mkdir(output,{recursive:true});
  const fixtureId='browser-'+Date.now(),message='TEST live '+fixtureId,reply='TEST Kraken reply '+fixtureId,offline='TEST offline '+fixtureId;
  const setText=async(browser,text)=>browser.evaluate(`(()=>{const input=document.querySelector('#kr-chat-input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const send=async(browser,text)=>{await setText(browser,text);await browser.waitFor('Boolean(document.querySelector(".kr-chat-send")&&!document.querySelector(".kr-chat-send").disabled)');await browser.evaluate('document.querySelector(".kr-chat-composer").requestSubmit();true');};
  try{
    // Force a history taller than the log: a hidden native dialog must scroll
    // only after showModal(), then mark the actually visible tail as read.
    const base='http://127.0.0.1:4339',adminFixture=await fetch(base+'/__test/fixture?identity=chat-owner').then(response=>response.json());
    const capture=await fetch(base+'/api/booking/config'),cookie=capture.headers.get('set-cookie').split(';')[0];
    for(let index=0;index<3;index++){
      const response=await fetch(base+'/api/kraken-dashboard/chat/messages',{method:'POST',headers:{Authorization:'Bearer '+adminFixture.token,Origin:base,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':fixtureId+'-history-'+index},body:JSON.stringify({conversationId:'chat-client-a',text:('TEST history '+index+' · '+fixtureId+'\n').repeat(6),locale:'de'})});
      assert.equal(response.status,200,'Seed long TEST history');
    }
    await customer.viewport(375,812);await owner.viewport(1280,900);
    await customer.send('Page.navigate',{url:'http://127.0.0.1:4339/__kraken_chat_test?identity=chat-client-a&lang=de'});
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-launcher"))',15000);
    await customer.evaluate('document.querySelector(".kr-chat-launcher").click();true');
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-message"))',15000);
    await customer.waitFor('document.querySelector(".kr-chat-log").scrollTop>0');
    await owner.send('Page.navigate',{url:'http://127.0.0.1:4339/__kraken_chat_test?identity=chat-owner&lang=es'});
    await owner.waitFor('Boolean(document.querySelector(".kr-chat-inbox-row"))',15000);
    await owner.evaluate('[...document.querySelectorAll(".kr-chat-inbox-row")].find(row=>row.innerText.includes("Anna TEST")).click();true');
    await owner.waitFor('Boolean(document.querySelector("#kr-chat-input"))');
    const started=performance.now();await send(customer,message);
    await owner.waitFor(`document.querySelector('.kr-chat-log').innerText.includes(${JSON.stringify(message)})`);
    const latencyMs=performance.now()-started;assert.ok(latencyMs<2000,`Browser message latency ${Math.round(latencyMs)}ms`);
    assert.equal(await customer.evaluate('document.documentElement.scrollWidth<=innerWidth'),true,'No mobile page overflow');
    await writeFile(path.join(output,'customer-de-375.png'),await customer.screenshot());
    await writeFile(path.join(output,'owner-es-1280.png'),await owner.screenshot());
    // A closed customer panel must not mark the owner's response read.
    await customer.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.waitFor('!document.querySelector("dialog.kr-chat-dialog")');
    await send(owner,reply);
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-launcher .kr-chat-badge"))');
    await customer.evaluate('document.querySelector(".kr-chat-launcher").click();true');
    await customer.send('Page.bringToFront');
    await customer.waitFor(`document.querySelector('.kr-chat-log').innerText.includes(${JSON.stringify(reply)})`);
    await customer.evaluate('window.dispatchEvent(new Event("focus"));true');
    try{await customer.waitFor('!document.querySelector(".kr-chat-launcher .kr-chat-badge")');}catch(error){
      console.log('READ_DIAGNOSTIC',JSON.stringify(await customer.evaluate(`(async()=>{const box=document.querySelector('.kr-chat-log'),tail=document.querySelector('.kr-chat-end'),f=await fetch('/__test/fixture?identity=chat-client-a').then(r=>r.json()),state=await fetch('/api/kraken-dashboard/chat',{headers:{Authorization:'Bearer '+f.token}}).then(r=>r.json());return{focus:document.hasFocus(),visibility:document.visibilityState,innerHeight,box:box?.getBoundingClientRect().toJSON(),tail:tail?.getBoundingClientRect().toJSON(),scrollTop:box?.scrollTop,scrollHeight:box?.scrollHeight,body:document.querySelector('.kr-chat-thread')?.innerText,state};})()`)));
      await writeFile(path.join(output,'read-failure.png'),await customer.screenshot());throw error;
    }
    await owner.waitFor('document.querySelector(".kr-chat-log").innerText.includes("Leído")');
    // Existing history remains visible offline; send is visibly unsent until manual retry.
    await customer.send('Network.enable');
    await customer.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await send(customer,offline);
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-message.pending button"))');
    assert.equal(await customer.evaluate(`document.querySelector('.kr-chat-log').innerText.includes(${JSON.stringify(message)})`),true);
    await writeFile(path.join(output,'customer-offline-de-375.png'),await customer.screenshot());
    await customer.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await customer.waitFor('navigator.onLine');
    await customer.evaluate('document.querySelector(".kr-chat-message.pending button").click();true');
    await owner.waitFor(`document.querySelector('.kr-chat-log').innerText.includes(${JSON.stringify(offline)})`);
    await customer.waitFor('!document.querySelector(".kr-chat-message.pending")');
    await customer.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await customer.waitFor('!document.querySelector("dialog.kr-chat-dialog")');
    await customer.evaluate('document.querySelector(".customer-booking-row .kr-chat-entry").click();true');
    await customer.waitFor('Boolean(document.querySelector(".kr-chat-booking select"))');
    assert.equal(await customer.evaluate('document.querySelector(".kr-chat-booking select").value'),'booking-chat-client-a');
    await send(customer,'TEST booking context '+fixtureId);
    await owner.waitFor(`document.querySelector('.kr-chat-log').innerText.includes(${JSON.stringify('TEST booking context '+fixtureId)})`);
    assert.equal(await owner.evaluate('document.querySelector(".kr-chat-log").innerText.includes("K-TEST-ANNA")'),true);
    const forbidden=await customer.evaluate(`(async()=>{const f=await fetch('/__test/fixture?identity=chat-client-a').then(r=>r.json());return(await fetch('/api/kraken-dashboard/chat?conversationId=chat-client-b',{headers:{Authorization:'Bearer '+f.token}})).status;})()`);
    assert.equal(forbidden,404);
    await customer.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await customer.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'),true);
    assert.deepEqual(errors,[]);
    const report={testOnly:true,latencyMs:Math.round(latencyMs),mobileWidth:375,desktopWidth:1280,offlineRetry:true,readReceipt:true,bookingContext:true,longHistoryReopensAtEnd:true,crossAccountApi:forbidden,errors};
    await writeFile(path.join(output,'browser-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await Promise.all([customer.close(),owner.close()]);}
});
