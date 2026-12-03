import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {startChrome} from './helpers/chrome-cdp.mjs';
const origin=process.env.KRAKEN_CHAT_TEST_ORIGIN||'http://127.0.0.1:4339';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw new Error('Local TEST fixture required');
const output=process.env.KRAKEN_CHAT_TEST_EVIDENCE;
const browser=await startChrome(),results=[];
const probe=()=>browser.evaluate("JSON.parse(document.querySelector('#chat-probe').textContent)");
try{
 await browser.viewport(1280,900);await browser.send('Page.navigate',{url:origin+'/__chat_session_regression'});
 await browser.waitFor("Boolean(window.__chatSession&&document.querySelector('#chat-probe'))");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).messages.length===1");
 await browser.evaluate("document.querySelector('#trust').click();true");await browser.waitFor("Boolean(localStorage.getItem('kraken-chat-test-v1:chat-session-a'))");
 await browser.evaluate("document.querySelector('#pending').click();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).pending.length===1");
 await browser.evaluate("window.__chatSession.switchToB();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).uid==='chat-session-b'&&JSON.parse(document.querySelector('#chat-probe').textContent).messages.some(row=>row.text==='PRIVATE B one')");
 await browser.evaluate("window.__chatSession.resolveOldA();true");await new Promise(resolve=>setTimeout(resolve,80));
 const switched=await probe();assert.equal(switched.uid,'chat-session-b');assert.equal(switched.pending.length,0);assert.equal(switched.trusted,false);assert.doesNotMatch(JSON.stringify(switched),/PRIVATE chat-session-a|UNSENT PRIVATE A/);
 assert.deepEqual(await browser.evaluate("[localStorage.getItem('kraken-chat-test-v1:chat-session-a'),localStorage.getItem('kraken-chat-test-v1:chat-session-b')]"),[null,null]);
 await browser.evaluate("document.querySelector('#trust').click();true");await browser.waitFor("Boolean(localStorage.getItem('kraken-chat-test-v1:chat-session-b'))");
 const cache=await browser.evaluate("localStorage.getItem('kraken-chat-test-v1:chat-session-b')");assert.match(cache,/PRIVATE B one/);assert.doesNotMatch(cache,/PRIVATE chat-session-a|UNSENT PRIVATE A/);
 results.push({test:'same React parent A→B resets messages, drafts, consent and cache; late A load/send/snapshot ignored',pass:true});
 await browser.evaluate("window.__chatSession.swapClient();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).messages.some(row=>row.text==='PRIVATE B two')");
 await browser.evaluate("window.__chatSession.emitOldB();true");await new Promise(resolve=>setTimeout(resolve,80));assert.doesNotMatch(JSON.stringify(await probe()),/old client/);
 results.push({test:'same UID with a replacement client ignores the previous subscription',pass:true});
 await browser.send('Page.navigate',{url:origin+'/__chat_session_regression?scenario=races'});await browser.waitFor("Boolean(window.__chatSession&&document.querySelector('#chat-probe'))");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).messages.at(-1)?.sequence===60");
 await browser.evaluate("window.__chatSession.resolveInitialRace();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).hasMore===true");
 let current=await probe();assert.equal(current.messages.at(-1).sequence,60);assert.equal(current.messages.length,10);assert.equal(current.conversations[0].lastSequence,60);
 await browser.evaluate("document.querySelector('#earlier').click();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).messages.length===60");
 await browser.evaluate("window.__chatSession.emitLiveRace();true");await browser.waitFor("JSON.parse(document.querySelector('#chat-probe').textContent).messages.length===61");
 await browser.evaluate("document.querySelector('#read').click();window.__chatSession.resolveReadRace();true");await new Promise(resolve=>setTimeout(resolve,80));
 current=await probe();assert.equal(current.messages[0].sequence,1);assert.equal(current.messages.at(-1).sequence,61);assert.equal(current.conversations[0].lastSequence,61);assert.equal(current.conversations[0].unreadCustomer,1);assert.equal(current.unread,1);
 results.push({test:'late HTTP and read replies retain newer realtime data and unread badge; paginated history survives next snapshot',pass:true});
 if(output){await mkdir(output,{recursive:true});await writeFile(output+'/session-races.json',JSON.stringify(results,null,2));}
 console.log(JSON.stringify(results,null,2));
}finally{await browser.close();}
