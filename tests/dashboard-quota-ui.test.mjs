import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {DashboardLoadError}=await import('../components/account/AccountDashboard.tsx');
const {accountText}=await import('../components/account/copy.ts');

function render(language,error='DATA_SERVICE_QUOTA_EXCEEDED',denied=false){
 const unexpected=()=>{throw Error('Rendering must not retry, navigate or sign out');};
 return renderToStaticMarkup(React.createElement(DashboardLoadError,{language,error,denied,onRetry:unexpected,onAccess:unexpected,onSignOut:unexpected}));
}

test('the unavailable-data view renders selected-language title, explanation and manual actions in six languages',()=>{
 const titles=new Set();
 for(const language of['de','en','es','pt','it','fr']){
  const html=render(language),title=accountText(language,'dataTemporarilyUnavailable'),body=accountText(language,'dataTemporarilyUnavailableBody');titles.add(title);
  assert.ok(title.length>10&&body.length>10);assert.ok(html.includes('<h1>'+title+'</h1>'),language);assert.ok(html.includes('<p>'+body+'</p>'),language);
  for(const key of['retry','access','logout'])assert.ok(html.includes(accountText(language,key)),language+'/'+key);
  assert.equal((html.match(/<button\b/g)||[]).length,3);assert.equal((html.match(/type="button"/g)||[]).length,3);
  assert.doesNotMatch(html,/DATA_SERVICE_QUOTA_EXCEEDED|Firebase|Firestore|billing|quota|CHF|iframe|http-equiv="refresh"|<script/i);
 }
 assert.equal(titles.size,6);
});

test('access denial keeps its own message and generic errors never render provider details',()=>{
 for(const language of['de','en','es','pt','it','fr']){
  const denied=render(language,'DATA_SERVICE_QUOTA_EXCEEDED',true);
  assert.ok(denied.includes(accountText(language,'restricted')));assert.ok(denied.includes(accountText(language,'forbidden')));
  assert.ok(!denied.includes(accountText(language,'dataTemporarilyUnavailableBody')));
  const generic=render(language,'PRIVATE_PROVIDER_DETAIL billing secret account@example.test');
  assert.ok(generic.includes(accountText(language,'loadError')));assert.doesNotMatch(generic,/PRIVATE_PROVIDER_DETAIL|billing|secret|account@example/);
 }
});
