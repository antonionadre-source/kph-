/** Private originals and all decoded/derived pixels remain in RAM; report contains metrics only. */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createServer} from 'vite';
import {startChrome} from './helpers/chrome-cdp.mjs';
const requests=[],results=[],externalRequests=[];
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:false,watch:{ignored:['**/.vercel/**','**/dist/**']}},plugins:[{name:'photo-preparation-request-audit',configureServer(server){server.middlewares.use((req,_res,next)=>{requests.push(req.url||'');next();});}}]});
await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port,browser=await startChrome();
const limit=3.5*1024*1024;
function check(value,label){assert.equal(value.type,'image/jpeg',label);assert.ok(value.bytes>0&&value.bytes<=limit,label+': transport size');assert.ok(value.width<=2000&&value.height<=2000,label+': dimensions');assert.equal(value.hasExif,false,label+': metadata');results.push({label,...value});}
try{
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});browser.on('Fetch.requestPaused',event=>{if(event.request.url.startsWith(origin+'/')||event.request.url.startsWith('blob:'+origin+'/'))void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{externalRequests.push(new URL(event.request.url).origin);void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 await browser.send('Page.navigate',{url:origin+'/tests/fixtures/chat-photo-prepare.html'});await browser.waitFor('window.__photoPrepareTest?.ready',30000);
 await browser.evaluate('window.__photoPrepareTest.synthetic()');const png=await browser.evaluate('window.__photoPrepareTest.prepare()');check(png,'PNG with transparent background');assert.ok(png.pixel.slice(0,3).every(value=>value>=245),'transparent pixels become white');assert.equal(requests.some(path=>/libheif/.test(path)),false,'JPEG/PNG must not load HEIC decoder');
 await browser.evaluate('window.__photoPrepareTest.synthetic("image/jpeg",true)');const rotated=await browser.evaluate('window.__photoPrepareTest.prepare()');check(rotated,'JPEG orientation baked into pixels');assert.deepEqual([rotated.width,rotated.height],[1500,2000]);
 check(await browser.evaluate('window.__photoPrepareTest.prepare(true)'),'main-thread fallback');const legacy=await browser.evaluate('window.__photoPrepareTest.legacy()');assert.equal(legacy.type,'image/jpeg');assert.ok(legacy.bytes<=limit);results.push({label:'legacy Canvas fallback',...legacy});
 assert.equal(await browser.evaluate('window.__photoPrepareTest.cancel()'),'CHAT_MEDIA_CANCELLED');results.push({label:'worker cancellation',pass:true});const concurrent=await browser.evaluate('window.__photoPrepareTest.concurrent()');assert.deepEqual(concurrent,{maxWorkers:1,count:3});results.push({label:'one decoder at a time',...concurrent});
 const paths=(process.env.KRAKEN_HEIC_TEST_FILES||'').split('|').filter(Boolean);for(let index=0;index<paths.length;index++){assert.ok(existsSync(paths[index]));const {root}=await browser.send('DOM.getDocument');const {nodeId}=await browser.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#photo'});await browser.send('DOM.setFileInputFiles',{nodeId,files:[paths[index]]});check(await browser.evaluate('window.__photoPrepareTest.prepare()'),'HEIC local original '+(index+1));}
 if(paths.length)assert.equal(requests.some(path=>/libheif/.test(path)),true,'HEIC fallback must load the pinned local decoder');assert.equal(requests.some(path=>path.startsWith('/api/')),false,'preparation cannot upload originals');assert.deepEqual(externalRequests,[]);
 const report={pass:true,privateImagesSaved:false,uploaded:false,physicalDevice:false,decoder:'libheif-js@1.23.5',results,externalRequests};if(process.env.KRAKEN_PHOTO_PREPARE_EVIDENCE)await writeFile(process.env.KRAKEN_PHOTO_PREPARE_EVIDENCE,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();await server.close();}
