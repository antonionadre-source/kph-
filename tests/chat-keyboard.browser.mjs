/** Geometry regression using simulated VisualViewport events, never a physical keyboard. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {startChrome} from './helpers/chrome-cdp.mjs';

const origin=process.env.KRAKEN_CHAT_KEYBOARD_ORIGIN||'http://127.0.0.1:4325';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Local fixture required; no customer or provider requests permitted.');
const output=process.env.KRAKEN_CHAT_KEYBOARD_EVIDENCE;
const browser=await startChrome();
const results={simulation:true,physicalDevice:false,externalRequests:[],checks:[]};
const setup=`(()=>{class Viewport extends EventTarget{height=innerHeight;width=innerWidth;offsetTop=0;offsetLeft=0;pageTop=0;pageLeft=0;scale=1;}const viewport=new Viewport();Object.defineProperty(window,'visualViewport',{configurable:true,get:()=>viewport});window.__keyboardViewport=(height,offsetTop=0)=>{Object.assign(viewport,{height,offsetTop,width:innerWidth});viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));};})()`;
const measure=`(()=>{const bounds=node=>{if(!node)return null;const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};};const input=document.querySelector('#kr-chat-input'),thread=document.querySelector('.kr-chat-thread'),row=document.querySelector('.kr-chat-compose-row'),v=visualViewport;return{layout:{width:innerWidth,height:innerHeight},viewport:{top:v.offsetTop,bottom:v.offsetTop+v.height,height:v.height},input:bounds(input),composer:bounds(row),dialog:bounds(document.querySelector('.kr-chat-dialog')),thread:bounds(thread),fontSize:parseFloat(getComputedStyle(input).fontSize),bodyWidth:document.documentElement.scrollWidth,draft:input.value,focused:document.activeElement===input,reply:Boolean(document.querySelector('.kr-chat-reply-preview')),density:thread.dataset.viewportDensity,controls:[...row.querySelectorAll('button')].map(button=>bounds(button)),sendCalls:window.__chatDirectPreview.sendCalls()};})()`;
async function settle(){await browser.evaluate('document.fonts.ready.then(()=>true)');await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');}
async function open(role,width,height,touch=true){
 await browser.viewport(width,height);
 await browser.send('Emulation.setTouchEmulationEnabled',{enabled:touch,maxTouchPoints:touch?5:1});
 await browser.send('Page.navigate',{url:origin+'/tests/fixtures/chat-direct-preview.html?view='+role+'&lang='+(role==='owner'?'es':'de')});
 await browser.waitFor('Boolean(window.__chatDirectPreview?.snapshot().ready&&document.querySelector("#kr-chat-input"))',30000);
 await settle();
}
async function viewport(height,top=0){await browser.evaluate(`document.querySelector('#kr-chat-input').focus();window.__keyboardViewport(${height},${top});true`);await settle();}
async function check(name){
 const value=await browser.evaluate(measure);
 assert.ok(value.input.y>=value.viewport.top-1&&value.input.bottom<=value.viewport.bottom+1,name+': input must stay above keyboard');
 assert.ok(value.composer.y>=value.viewport.top-1&&value.composer.bottom<=value.viewport.bottom+1,name+': composer must stay visible');
 assert.equal(value.bodyWidth,value.layout.width,name+': no horizontal overflow');
 assert.ok(value.controls.every(control=>control.width>=44&&control.height>=44),name+': 44px touch targets');
 assert.ok(value.focused,name+': focus must remain in input');
 results.checks.push({name,...value});
 if(output){await mkdir(output,{recursive:true});await writeFile(output+'/'+name+'.png',await browser.screenshot());}
 return value;
}
async function draftWithReply(){
 await browser.evaluate(`(()=>{document.querySelector('.kr-chat-message-actions button').click();const input=document.querySelector('#kr-chat-input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'First line\\nSecond line\\nThird line\\nFourth line\\nFifth line');input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();return true;})()`);
 await settle();
 assert.equal(await browser.evaluate('Boolean(document.querySelector(".kr-chat-reply-preview"))'),true,'quoted reply fixture');
}
try{
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
 browser.on('Fetch.requestPaused',event=>{if(event.request.url.startsWith(origin+'/'))void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{results.externalRequests.push(new URL(event.request.url).origin);void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:setup});
 for(const role of ['owner','client'])for(const [width,height,visible,top] of [[390,844,450,0],[390,844,450,48],[844,390,170,0],[844,390,200,40],[844,390,280,0]]){
  const name=role+'-'+width+'-visible'+visible+'-offset'+top;
  await open(role,width,height);await viewport(visible,top);
  assert.ok((await check(name)).fontSize>=16,'touch font avoids focus zoom');
  await draftWithReply();const stressed=await check(name+'-reply-multiline');
  assert.equal(stressed.sendCalls,0,'editing must not send');
  await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\n',windowsVirtualKeyCode:13});
  await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await settle();assert.equal(await browser.evaluate('window.__chatDirectPreview.sendCalls()'),0,'touch Enter must add a newline');
  await viewport(height);const closed=await check(name+'-keyboard-closed');assert.equal(closed.density,'normal');assert.ok(closed.draft.includes('Fifth line'),'draft survives closing keyboard');
 }
 for(const role of ['owner','client']){
  await open(role,390,844);await viewport(450);await draftWithReply();
  const draft=await browser.evaluate('document.querySelector("#kr-chat-input").value');
  await browser.viewport(844,390);await viewport(170);const rotated=await check(role+'-rotate-with-draft');assert.equal(rotated.draft,draft);
 }
 await open('client',1280,800,false);await viewport(800);const desktop=await check('desktop-unchanged');assert.equal(desktop.dialog.width,400);assert.equal(desktop.density,'normal');
 await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await open('client',844,390);await viewport(170);await draftWithReply();await check('reduced-motion');
 assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".kr-chat-thread")).animationName'),'none');
 assert.deepEqual(results.externalRequests,[],'fixture must not contact providers');
 if(output)await writeFile(output+'/keyboard-regression.json',JSON.stringify(results,null,2)+'\n');
 console.log(JSON.stringify({simulation:true,physicalDevice:false,checks:results.checks.length,externalRequests:results.externalRequests,pass:true}));
}finally{await browser.close();}
