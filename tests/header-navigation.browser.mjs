// node --test tests/header-navigation.browser.mjs
// Optional: CHROME_BIN, KRAKEN_HEADER_EVIDENCE_DIR. Uses an isolated local profile;
// it never opens a personal browser session or connects to a production service.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startChrome} from './helpers/chrome-cdp.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidence=process.env.KRAKEN_HEADER_EVIDENCE_DIR;
const results=[];
const bundle=await build({
  stdin:{resolveDir:root,loader:'tsx',contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {I18nProvider} from './i18n.ts';
    import './components/home/approved-home.css';
    import './components/home/responsive-fixes.css';
    import './components/home/home-language.css';
    import './components/home/device-fixes.css';
    import './components/home/design-system.css';
    import './components/home/conversion-home.css';
    import ApprovedHeader from './components/home/ApprovedHeader.tsx';
    const language=new URLSearchParams(location.search).get('lang')||'de';
    localStorage.clear();sessionStorage.clear();
    window.__headerRequests=[];
    window.fetch=async(input,options={})=>{
      window.__headerRequests.push({method:options.method||'GET',url:String(input)});
      throw Error('Isolated header fixture: service requests are disabled');
    };
    document.addEventListener('click',event=>{
      const link=event.target.closest('a');
      if(link){window.__lastHeaderHref=link.getAttribute('href');event.preventDefault();}
    });
    function Fixture(){
      const [page,setPage]=useState('services');
      window.__fixtureSetPage=setPage;
      return <div className="kraken-home"><ApprovedHeader onNavigate={()=>{}} page={page}/><main id="main" style={{minHeight:'150vh',padding:24,background:'#f3f8fb'}}><h1>Kraken · Header regression fixture</h1><button id="fixture-after" type="button" style={{minHeight:44,padding:12}}>After navigation</button></main></div>;
    }
    createRoot(document.getElementById('root')).render(<I18nProvider initialLanguage={language}><Fixture/></I18nProvider>);
  `},
  bundle:true,platform:'browser',format:'iife',outfile:'fixture.js',write:false,
  define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent',
  plugins:[{name:'header-fixture-assets',setup(builder){
    builder.onResolve({filter:/^\//},args=>args.kind==='url-token'?{path:args.path,external:true}:null);
  }}],
});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).contents;
const css=bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.contents||Buffer.from('');
let rejectedHttpMutations=0;
const server=createServer(async(req,res)=>{
  if(req.method!=='GET'){rejectedHttpMutations++;res.writeHead(405);res.end('GET-only fixture');return;}
  const pathname=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'");
  if(pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
  if(pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
  if(/^(?:\/(?:en|es|pt|it|fr))?\/(?:leistungen)?\/?$/.test(pathname)){
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0"><div id="root"></div><script src="/fixture.js"></script></body></html>');return;
  }
  const file=path.resolve(root,'public','.'+decodeURIComponent(pathname));
  if(!file.startsWith(path.join(root,'public')+path.sep)){res.writeHead(404);res.end();return;}
  try{res.setHeader('Content-Type',({'.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
async function frame(){await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');}
async function click(selector){await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await frame();}
async function focus(selector){await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);await frame();}
async function key(key,code,windowsVirtualKeyCode,modifiers=0){
  await browser.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code,windowsVirtualKeyCode,modifiers});
  await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode,modifiers});await frame();
}
async function actualClick(selector){
  const point=await browser.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+Math.min(r.width/2,24),y:r.y+Math.min(r.height/2,24)}})()`);
  await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
  await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await frame();
}
async function state(){return browser.evaluate(`({open:document.getElementById('menuToggle').getAttribute('aria-expanded')==='true',hidden:document.getElementById('mobileNav').hidden,active:document.activeElement?.id||document.activeElement?.getAttribute('href'),width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth})`);}
async function boot(language,width,height=900){
  await browser.viewport(width,height);
  await browser.send('Page.navigate',{url:origin+(language==='de'?'':'/'+language)+'/leistungen?lang='+language});
  await browser.waitFor(`document.getElementById('menuToggle')&&document.documentElement.lang===${JSON.stringify(language==='de'?'de-CH':language)}`);
  await frame();
}
async function measure(record,selector){
  const boxes=await browser.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return{label:e.textContent?.trim()||e.getAttribute('aria-label'),width:r.width,height:r.height,left:r.left,right:r.right}})`);
  for(const box of boxes){assert.ok(box.width>=43.9&&box.height>=43.9,`${record.label}: touch target ${box.label} is ${box.width}×${box.height}`);assert.ok(box.left>=-.5&&box.right<=record.width+.5,`${record.label}: ${box.label} must fit inside viewport`);}
  return boxes;
}
async function capture(record){if(evidence){
  await browser.evaluate(`Promise.all(document.getElementById('mobileNav').getAnimations().map(animation=>animation.finished.catch(()=>{})))`);await frame();
  const name=`header-${record.label}.png`;await writeFile(path.join(evidence,name),await browser.screenshot());record.screenshot=name;
}}

test('main navigation is responsive, localized and keyboard operable without production requests',async()=>{
  if(evidence)await mkdir(evidence,{recursive:true});
  browser=await startChrome();let passed=false;
  try{
    for(const language of ['de','en','es','pt','it','fr'])for(const [width,height] of [[320,667],[375,812],[768,1024],[1024,768],[1280,900],[1600,1000]]){
      const record={label:`${width}-${language}`,language,width,height};results.push(record);
      await boot(language,width,height);
      const desktop=width>=1600;
      assert.equal((await state()).scrollWidth,width,`${record.label}: closed header must not overflow horizontally`);
      const nav=desktop?'.desktop-nav':'.mobile-nav .header-primary-links';
      if(!desktop){
        await focus('#menuToggle');await key('ArrowDown','ArrowDown',40);
        assert.equal((await state()).open,true,`${record.label}: ArrowDown must open the main menu`);
        assert.equal(await browser.evaluate(`document.activeElement===document.querySelector('.mobile-nav .header-primary-links a')`),true,`${record.label}: ArrowDown must focus first navigation link`);
      }
      const links=await browser.evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(nav+' a')})).map(a=>({href:a.getAttribute('href'),text:a.textContent.trim(),current:a.getAttribute('aria-current')}))`);
      const prefix=language==='de'?'':'/'+language;
      assert.deepEqual(links.map(link=>link.href),['/umzugsreinigung','/leistungen','/kleine-umzuege','/ueber-uns','/kontakt'].map(route=>prefix+route),`${record.label}: destinations and locale must remain intact`);
      assert.equal(links[1].current,'page',`${record.label}: services current-page marker`);
      assert.ok(links.every(link=>link.text.length>0));
      record.links=links;record.targets=await measure(record,desktop?'.desktop-nav a':'.mobile-nav a,.mobile-nav button,#menuToggle');
      assert.equal((await state()).scrollWidth,width,`${record.label}: open header must not overflow horizontally`);
      if((width===375&&language==='es')||(width===1280&&language==='fr')||(width===1600&&language==='de'))await capture(record);
      if(!desktop){
        await key('Escape','Escape',27);
        assert.equal((await state()).open,false,`${record.label}: Escape closes`);
        assert.equal((await state()).active,'menuToggle',`${record.label}: Escape restores trigger focus`);
        await key('ArrowUp','ArrowUp',38);
        assert.equal(await browser.evaluate(`document.activeElement===Array.from(document.querySelectorAll('.mobile-nav .header-primary-links a')).at(-1)`),true,`${record.label}: ArrowUp focuses final primary link`);
        await actualClick('#fixture-after');
        assert.equal((await state()).open,false,`${record.label}: outside pointer closes`);
      }
      record.passed=true;
    }
    // Exercise dismissal paths at a desktop/tablet collapsed breakpoint with room
    // for the entire panel, then check the short landscape and reduced-motion cases.
    await boot('es',1280,1000);
    await actualClick('#menuToggle');
    assert.equal((await state()).open,true,'pointer press opens main menu');
    await actualClick('#menuToggle');
    assert.equal((await state()).open,false,'pointer press on same trigger closes menu');
    await actualClick('#menuToggle');
    await browser.evaluate(`document.querySelector('.mobile-nav').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);await frame();
    assert.equal((await state()).open,true,'clicking panel whitespace must not close it');
    await click('.mobile-nav .header-primary-links a:nth-child(2)');
    assert.equal((await state()).open,false,'following a navigation link closes the panel');
    assert.equal(await browser.evaluate('window.__lastHeaderHref'),'/es/leistungen');
    await click('#menuToggle');await click('.header-menu-close');
    assert.equal((await state()).open,false,'dedicated close control closes the menu');
    assert.equal((await state()).active,'menuToggle','close control restores trigger focus');
    await click('#menuToggle');
    await focus('.mobile-nav a:last-of-type');
    // Start at the actual final focusable descendant, so Tab genuinely exits header.
    await browser.evaluate(`Array.from(document.querySelectorAll('.mobile-nav a,.mobile-nav button')).filter(e=>e.getClientRects().length).at(-1).focus()`);await frame();
    await key('Tab','Tab',9);
    assert.equal((await state()).active,'fixture-after','natural Tab order exits to the content');
    assert.equal((await state()).open,false,'leaving header with Tab closes menu');
    await click('#menuToggle');await browser.waitFor(`!!document.querySelector('.ka-account-trigger')`);await actualClick('.ka-account-trigger');
    assert.equal((await state()).open,false,'account selector and main menu must not overlap');
    await key('Escape','Escape',27);
    await click('#menuToggle');await click('#home-language-selector');
    assert.equal((await state()).open,false,'language selector and main menu must not overlap');
    await click('.home-language-options button[lang="fr"]');
    await browser.waitFor(`document.documentElement.lang==='fr'`);
    await click('#menuToggle');
    assert.ok(await browser.evaluate(`document.querySelector('.mobile-nav .header-primary-links a').getAttribute('href').startsWith('/fr/')`),'language changes update navigation immediately');
    await browser.evaluate(`window.__fixtureSetPage('contact')`);await frame();
    assert.equal((await state()).open,false,'page prop change closes the menu');
    await browser.evaluate(`window.__fixtureSetPage('moveout')`);await frame();await click('#menuToggle');
    assert.equal(await browser.evaluate(`document.querySelector('.mobile-nav .header-primary-links a').getAttribute('aria-current')`),'page','move-out cleaning marks its own destination active');
    await key('Escape','Escape',27);
    await click('#menuToggle');await browser.viewport(1600,1000);await frame();
    assert.equal((await state()).open,false,'expanding to desktop closes mobile disclosure');
    await boot('fr',844,390);await click('#menuToggle');
    const landscape=await browser.evaluate(`(()=>{const e=document.getElementById('mobileNav'),r=e.getBoundingClientRect();return{bottom:r.bottom,viewport:innerHeight,overflow:getComputedStyle(e).overflowY,scroll:e.scrollHeight,client:e.clientHeight}})()`);
    assert.ok(landscape.bottom<=landscape.viewport+.5,'landscape menu stays inside viewport');
    if(landscape.scroll>landscape.client)assert.match(landscape.overflow,/auto|scroll/,'short landscape permits panel scrolling');
    await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await boot('es',375,812);await click('#menuToggle');
    const motion=await browser.evaluate(`(()=>{const s=getComputedStyle(document.getElementById('mobileNav'));return{animationName:s.animationName,animationDuration:s.animationDuration,transitionDuration:s.transitionDuration}})()`);
    assert.ok(motion.animationName==='none'||motion.animationDuration.split(',').every(value=>parseFloat(value)<=.001),'reduced motion removes panel movement');
    if(evidence)await writeFile(path.join(evidence,'header-reduced-motion.png'),await browser.screenshot());
    await key('Escape','Escape',27);
    await browser.evaluate(`document.documentElement.style.setProperty('--kraken-cookie-notice-height','86px')`);
    await click('#menuToggle');
    assert.ok(await browser.evaluate(`document.getElementById('mobileNav').getBoundingClientRect().bottom<=innerHeight-86-16`),'main menu reserves the real cookie notice height');
    await browser.evaluate(`(()=>{const panel=document.getElementById('mobileNav');panel.scrollTop=panel.scrollHeight;const cta=panel.querySelector('.header-menu-quote'),r=cta.getBoundingClientRect(),launcher=document.createElement('button');launcher.id='fixture-kai';launcher.style.cssText='position:fixed;z-index:55;right:12px;top:'+r.top+'px;width:56px;height:56px';document.body.append(launcher)})()`);await frame();
    assert.equal(await browser.evaluate(`(()=>{const cta=document.querySelector('.header-menu-quote'),r=cta.getBoundingClientRect();return cta.contains(document.elementFromPoint(r.right-12,r.top+24))})()`),true,'Kai cannot intercept the menu quote action');
    assert.deepEqual(await browser.evaluate('window.__headerRequests'),[],'fixture must not contact application services');
    assert.equal(rejectedHttpMutations,0);
    results.push({label:'interaction-landscape-reduced-motion',passed:true,landscape,motion});passed=true;
  }finally{
    if(evidence)await writeFile(path.join(evidence,'header-navigation.json'),JSON.stringify({passed,origin:'isolated-loopback-fixture',outboundCustomerMutations:0,rejectedHttpMutations,results},null,2)+'\n');
    await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
});
