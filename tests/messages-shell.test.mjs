import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {I18nProvider}=await import('../i18n.ts');
const {ChatProvider}=await import('../components/account/chat/ChatProvider.tsx');
const {default:DashboardShell,dashboardTab,personalDashboardData}=await import('../components/account/DashboardShell.tsx');
const {default:AdminDashboard}=await import('../components/account/AdminDashboard.tsx');
const {messagesShellText,personalOwnerMessagesEnabled,adminMessagesBooking}=await import('../components/account/messages-shell-copy.ts');

const snapshot={session:{uid:'local-owner',role:'admin',name:'TEST Owner',email:'owner@example.test',locale:'es'},customers:[],properties:[],bookings:[],messages:[],audit:[],contactEnquiries:[],capabilities:{allowedCheckoutOrigins:[],messages:true,emailReplies:true,payments:false,refunds:false}};
const gateway=new Proxy({mode:'test'},{get(target,key){return key in target?target[key]:()=>{throw Error('Rendering must never invoke a booking or payment operation');};}});
const client=new Proxy({},{get(){return()=>{throw Error('SSR must never load, subscribe or mutate the chat');};}});
function render(element,{connected=false,data=snapshot,language='es'}={}){
 const child=connected?React.createElement(ChatProvider,{data,client,admin:true},element):element;
 return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},child));
}
function shell(tab,extra={}){return React.createElement(DashboardShell,{data:snapshot,gateway,tab,admin:true,onNavigate(){},onSignOut:async()=>{},refresh:async()=>{},notify(){},...extra});}

test('owner personal route offers the staff inbox without treating its authenticated identity as a customer',()=>{
 assert.equal(personalOwnerMessagesEnabled(false,'admin',true),true);
 assert.equal(personalOwnerMessagesEnabled(true,'admin',true),false);
 assert.equal(personalOwnerMessagesEnabled(false,'customer',true),false);
 for(const role of ['admin','customer'])assert.equal(personalOwnerMessagesEnabled(false,role,false),false);
 for(const language of ['de','en','es','pt','it','fr']){
  const html=render(shell('home',{admin:false,ownerMessagesEntry:true}),{language});
  assert.ok(html.includes(messagesShellText(language,'ownerMessages')));
  assert.match(html,/owner-personal-messages/);
  assert.match(html,/href="(?:\/(?:en|es|pt|it|fr))?\/admin\?tab=messages"/);
  assert.doesNotMatch(html,/kr-chat-dialog|kr-chat-launcher|kr-chat-error/);
 }
 assert.equal(messagesShellText('unknown','ownerMessages'),messagesShellText('de','ownerMessages'));
});

test('Messages gets only the compact owner rail while other views retain their full sidebar and calendar',()=>{
 const direct=render(shell('messages'),{connected:true});
 assert.match(direct,/admin-shell is-messages-shell/);assert.match(direct,/class="messages-rail"/);assert.match(direct,/admin-content messages-content/);
 assert.doesNotMatch(direct,/mini-calendar|sidebar-profile|admin-mobile-header|class="sidebar/);
 assert.match(direct,/title="Mensajes" aria-label="Mensajes"/);
 assert.match(direct,/title="Consultas de Contacto" aria-label="Consultas de Contacto"/);
 assert.match(direct,/aria-current="page"/);
 const other=render(shell('cash'),{connected:true}),legacy=render(shell('messages'));
 for(const html of [other,legacy]){assert.match(html,/class="sidebar /);assert.match(html,/mini-calendar/);assert.doesNotMatch(html,/is-messages-shell|class="messages-rail"/);}
 assert.doesNotMatch(other,/Consultas de Contacto/);
});

test('connected Messages omits the page heading and keeps form enquiries in their explicit staff-only subview',()=>{
 const props={data:snapshot,gateway,tab:'messages',onTabChange(){},refresh:async()=>{},notify(){}};
 const direct=render(React.createElement(AdminDashboard,props),{connected:true});
 assert.match(direct,/admin-page admin-page-messages/);assert.match(direct,/kr-chat-inbox/);
 assert.doesNotMatch(direct,/admin-page-heading|admin-contact-enquiries/);
 const contact=render(React.createElement(AdminDashboard,{...props,tab:'contacts'}),{connected:true});
 assert.match(contact,/admin-contact-enquiries/);assert.match(contact,/Consultas de Contacto/);assert.doesNotMatch(contact,/kr-chat-inbox/);
 const deniedData={...snapshot,session:{...snapshot.session,role:'customer'},contactEnquiries:[{id:'private-form',message:'STAFF SECRET'}]};
 const denied=render(React.createElement(AdminDashboard,{...props,data:deniedData,tab:'contacts'}),{data:deniedData});
 assert.doesNotMatch(denied,/admin-contact-enquiries|STAFF SECRET/);
 assert.equal(dashboardTab('?tab=contacts',true,false,true),'contacts');
 assert.equal(dashboardTab('?tab=contacts',true,false,false),'today');
 assert.equal(dashboardTab('?tab=contacts',false,false,true),'home');
});

test('owner personal projection still excludes other customers and the staff contact inbox',()=>{
 const data={...snapshot,bookings:[{id:'own-order',customerId:snapshot.session.uid},{id:'other-order',customerId:'another-client'}],customers:[{id:snapshot.session.uid},{id:'another-client'}],properties:[{id:'own-home',ownerId:snapshot.session.uid},{id:'other-home',ownerId:'another-client'}],messages:[{id:'own-message',bookingId:'own-order'},{id:'other-message',bookingId:'other-order'}],audit:[{bookingId:'own-order'},{bookingId:'other-order'}],contactEnquiries:[{id:'staff-form'}]};
 const personal=personalDashboardData(data);
 assert.deepEqual(personal.bookings.map(row=>row.id),['own-order']);assert.deepEqual(personal.properties.map(row=>row.id),['own-home']);assert.deepEqual(personal.customers.map(row=>row.id),[snapshot.session.uid]);assert.deepEqual(personal.messages.map(row=>row.id),['own-message']);assert.equal(personal.audit.length,1);assert.equal(Object.hasOwn(personal,'contactEnquiries'),false);
 assert.equal(data.bookings.length,2);assert.equal(data.contactEnquiries.length,1);
});

test('the actual booking event bridge selects only staff-authorized snapshot bookings and removes its listener',()=>{
 const source=ts.createSourceFile('AdminDashboard.tsx',readFileSync(new URL('../components/account/AdminDashboard.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const effects=[];
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='useEffect'&&node.arguments[0]?.getText(source).includes("'kraken-chat-open-booking'"))effects.push(node.arguments[0]);ts.forEachChild(node,visit);}
 visit(source);assert.equal(effects.length,1);
 const javascript=ts.transpileModule('const install='+effects[0].getText(source)+';', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const listeners=new Map(),calls=[],data={...snapshot,bookings:[{id:'allowed-booking'}]};
 const window={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:(name,handler)=>{assert.equal(listeners.get(name),handler);listeners.delete(name);}};
 const install=runInNewContext(javascript+';install',{window,data,adminMessagesBooking,setSelectedId:id=>calls.push(['select',id]),setError:()=>{},setMessageText:()=>{},onTabChange:tab=>calls.push(['tab',tab])});
 const cleanup=install(),handle=listeners.get('kraken-chat-open-booking');assert.equal(typeof handle,'function');
 handle({detail:{bookingId:'unlisted-booking'}});handle({detail:{bookingId:42}});handle({detail:{}});assert.equal(calls.length,0);
 handle({detail:{bookingId:'allowed-booking'}});assert.deepEqual(calls,[['select','allowed-booking'],['tab','orders']]);
 data.session={...snapshot.session,role:'customer'};handle({detail:{bookingId:'allowed-booking'}});assert.equal(calls.length,2);
 cleanup();assert.equal(listeners.size,0);
});

test('the actual Messages viewport effect follows the keyboard and restores styles, classes and listeners on exit',()=>{
 const source=ts.createSourceFile('DashboardShell.tsx',readFileSync(new URL('../components/account/DashboardShell.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),effects=[];
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='useEffect'&&node.arguments[0]?.getText(source).includes("'kraken-messages-shell-active'"))effects.push(node.arguments[0]);ts.forEachChild(node,visit);}
 visit(source);assert.equal(effects.length,1);
 const javascript=ts.transpileModule('const install='+effects[0].getText(source)+';', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const styles=new Map([['--kr-messages-viewport-height',{value:'900px',priority:'important'}]]),classes=new Set(['unrelated-body-class']);
 const events=()=>{const all=new Map();return{all,addEventListener(name,handler){const set=all.get(name)||new Set();set.add(handler);all.set(name,set);},removeEventListener(name,handler){all.get(name)?.delete(handler);if(!all.get(name)?.size)all.delete(name);}};};
 const viewport={...events(),height:668,offsetTop:0},window={...events(),innerHeight:668,visualViewport:viewport};
 const document={documentElement:{style:{getPropertyValue:name=>styles.get(name)?.value||'',getPropertyPriority:name=>styles.get(name)?.priority||'',setProperty:(name,value,priority='')=>styles.set(name,{value,priority}),removeProperty:name=>styles.delete(name)}},body:{classList:{contains:name=>classes.has(name),add:name=>classes.add(name),remove:name=>classes.delete(name)}}};
 const install=runInNewContext(javascript+';install',{window,document,messagesMode:true}),cleanup=install();
 assert.equal(styles.get('--kr-messages-viewport-height').value,'668px');assert.equal(styles.get('--kr-messages-viewport-top').value,'0px');assert.equal(classes.has('kraken-messages-shell-active'),true);
 viewport.height=310.4;viewport.offsetTop=72.7;for(const callback of viewport.all.get('resize'))callback();
 assert.equal(styles.get('--kr-messages-viewport-height').value,'310px');assert.equal(styles.get('--kr-messages-viewport-top').value,'73px');
 assert.ok(viewport.all.has('scroll'));assert.ok(window.all.has('resize'));assert.ok(window.all.has('orientationchange'));
 cleanup();assert.deepEqual(styles.get('--kr-messages-viewport-height'),{value:'900px',priority:'important'});assert.equal(styles.has('--kr-messages-viewport-top'),false);assert.deepEqual([...classes],['unrelated-body-class']);assert.equal(viewport.all.size,0);assert.equal(window.all.size,0);
 const inactive=runInNewContext(javascript+';install',{window,document,messagesMode:false});assert.equal(inactive(),undefined);assert.equal(viewport.all.size,0);assert.equal(window.all.size,0);
 window.visualViewport=undefined;window.innerHeight=390;
 const fallback=runInNewContext(javascript+';install',{window,document,messagesMode:true}),closeFallback=fallback();assert.equal(styles.get('--kr-messages-viewport-height').value,'390px');
 window.innerHeight=400;for(const callback of window.all.get('orientationchange'))callback();assert.equal(styles.get('--kr-messages-viewport-height').value,'400px');closeFallback();assert.equal(window.all.size,0);
});
