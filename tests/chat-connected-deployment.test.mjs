import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync,symlinkSync,lstatSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validateConnectedTestDeployment,CHAT_TEST_DEPLOYMENT,connectedTestLocalBuildConfig,buildConnectedTest,safePreflightFailure} from '../scripts/chat-connected-test-preflight.mjs';

// Clearly synthetic, never used in a provider request.
function fixture(){
  const projectId='kraken-chat-test',origin=CHAT_TEST_DEPLOYMENT.origin;
  return{
    KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:projectId,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:origin,
    KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify(['antonionadre2@gmail.com','antonionadre2+kraken-chat-test@gmail.com']),
    APP_URL:origin,NODE_OPTIONS:'--experimental-require-module',BOOKING_ENABLED:'true',BOOKING_FIREBASE_PROJECT_ID:projectId,BOOKING_FIREBASE_DATABASE_ID:'(default)',PAYREXX_MODE:'test',BOOKING_TOKEN_SECRET:'fake-test-only-secret-that-is-not-a-provider-key',
    FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:projectId,client_email:'fixture@'+projectId+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC FIXTURE NOT A KEY\n-----END PRIVATE KEY-----'}),
    VITE_KRAKEN_CHAT_TEST_ENABLED:'true',VITE_KRAKEN_CHAT_TEST_ORIGIN:origin,VITE_KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',
    VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({projectId,authDomain:projectId+'.firebaseapp.com',apiKey:'AIza'+'F'.repeat(35),appId:'1:123456789:web:fixture-test-only'}),
  };
}
test('deployment preflight accepts the approved TEST and exposes only four public build values',()=>{
  const input=fixture(),result=validateConnectedTestDeployment(input);
  assert.equal(result.server.projectId,'kraken-chat-test');assert.equal(result.emailEnabled,false);
  assert.equal(Object.keys(result.publicBuildEnv).length,4);assert.equal(JSON.stringify(result.publicBuildEnv).includes('PRIVATE KEY'),false);
  assert.equal(result.publicBuildEnv.NODE_OPTIONS,undefined);
});
test('TEST runtime requires exactly the approved require-ESM flag without accepting extra Node options',()=>{
  for(const value of [undefined,'','--no-experimental-require-module','--experimental-require-module --require /synthetic/unapproved.js',' --experimental-require-module'])assert.throws(()=>validateConnectedTestDeployment({...fixture(),NODE_OPTIONS:value}),/TEST_RUNTIME_NODE_OPTIONS_REQUIRED/);
  assert.throws(()=>validateConnectedTestDeployment({...fixture(),VITE_NODE_OPTIONS:'--experimental-require-module'}),/UNAPPROVED_PUBLIC_BUILD_VARIABLE/);
});
test('deployment preflight rejects production, other projects/origins, extra VITE values and inherited provider credentials',()=>{
  for(const change of [
    {VERCEL_ENV:'production'}, {VERCEL_PROJECT_ID:'prj_vkZiyfkHn6SLHf1ViysGRbPy0WXz'},
    {KRAKEN_CHAT_TEST_ORIGIN:'https://krakenpfm.ch',APP_URL:'https://krakenpfm.ch'},
    {BOOKING_FIREBASE_PROJECT_ID:'vivid-kite-477020-h6'}, {VITE_RESEND_API_KEY:'fake'},
    {RESEND_API_KEY:'fake'}, {PAYREXX_API_SECRET:'fake'}, {GOOGLE_APPLICATION_CREDENTIALS:'/fake/production.json'},
    {KRAKEN_CHAT_TEST_ALLOWED_EMAILS:'["other@example.test"]'}, {KRAKEN_CHAT_TEST_EMAIL_ENABLED:'true'},
  ])assert.throws(()=>validateConnectedTestDeployment({...fixture(),...change}));
});
test('preflight failure reports an allowlisted stage and ENOSPC without private diagnostics',()=>{
  const privateMarker='SYNTHETIC_PRIVATE_VALUE_DO_NOT_PRINT';
  const error=Object.assign(new Error(privateMarker),{code:'ENOSPC',path:'/private/'+privateMarker,expected:privateMarker,actual:privateMarker,preflightStage:'output-prepare-and-verify'});
  const result=safePreflightFailure(error);
  assert.deepEqual(result,{name:'Error',code:'ENOSPC',stage:'output-prepare-and-verify',secretValuesPrinted:false});
  assert.equal(JSON.stringify(result).includes(privateMarker),false);
  assert.deepEqual(safePreflightFailure({name:privateMarker,code:privateMarker,preflightStage:privateMarker}),{name:'Error',code:'TEST_PREFLIGHT_FAILED',stage:'arguments',secretValuesPrinted:false});
});
test('TEST local config overrides repository npm-ci and removes crons without mutating the original',()=>{
  const original={framework:'express',buildCommand:'npm run build:vercel',installCommand:'npm ci --include=dev',regions:['iad1'],crons:[{path:'/api/booking/maintenance',schedule:'0 8 * * *'}],functions:{'server.ts':{includeFiles:'dist/*.html'}},headers:[{source:'/(.*)',headers:[]}]};
  const before=JSON.stringify(original),result=connectedTestLocalBuildConfig(original);
  assert.deepEqual(result.crons,[]);assert.match(result.installCommand,/^node -e /);assert.doesNotMatch(result.installCommand,/npm\s+(?:ci|install)|pnpm|yarn|bun\s+install/);
  assert.deepEqual(result.regions,['fra1']);assert.deepEqual(original.regions,['iad1']);
  assert.deepEqual(result.functions,original.functions);assert.deepEqual(result.headers,original.headers);assert.equal(JSON.stringify(original),before);
  assert.throws(()=>connectedTestLocalBuildConfig({...original,buildCommand:'npm run other'}));
});
test('TEST build passes temporary --local-config, restores cache on failure and preserves dependency symlink',()=>{
  const root=mkdtempSync(path.join(os.tmpdir(),'kraken-test-build-guard-')),deps=path.join(root,'reviewed-modules');
  try{
    mkdirSync(path.join(root,'.vercel'));mkdirSync(deps);
    for(const name of ['vite','tsx','firebase-admin','express','esbuild','dotenv']){mkdirSync(path.join(deps,name));writeFileSync(path.join(deps,name,'package.json'),'{}');}
    symlinkSync(deps,path.join(root,'node_modules'),'dir');
    const project=JSON.stringify({projectId:'original-link',orgId:'original-team',settings:{framework:'express',buildCommand:'npm run build:vercel'}}),config=JSON.stringify({framework:'express',buildCommand:'npm run build:vercel',installCommand:'npm ci --include=dev',crons:[{path:'/existing',schedule:'0 8 * * *'}]});
    writeFileSync(path.join(root,'.vercel/project.json'),project);writeFileSync(path.join(root,'vercel.json'),config);writeFileSync(path.join(root,'.vercel/.env.preview.local'),'OLD_TEST_PUBLIC=1\n');
    let called=false;
    assert.throws(()=>buildConnectedTest(root,validateConnectedTestDeployment(fixture()),'/fake/cli',{
      prepare:(directory,options)=>{assert.equal(directory,root);options.run(options.cli,['build'],{env:{RESEND_API_KEY:'must-not-propagate'}});throw Error('SYNTHETIC_BUILD_FAILURE');},
      run:(_cli,args,options)=>{
        called=true;const temporary=args[args.indexOf('--local-config')+1];assert.equal(path.dirname(temporary),root);
        assert.equal(args[args.indexOf('--project')+1],CHAT_TEST_DEPLOYMENT.projectId);assert.equal(args[args.indexOf('--environment')+1],'preview');
        const actual=JSON.parse(readFileSync(temporary,'utf8'));assert.deepEqual(actual.crons,[]);assert.deepEqual(actual.regions,['fra1']);assert.match(actual.installCommand,/^node -e /);assert.equal(options.env.RESEND_API_KEY,undefined);assert.equal(options.env.FIREBASE_SERVICE_ACCOUNT_JSON,undefined);assert.equal(options.env.NODE_OPTIONS,undefined);return{status:0};
      },
    }),/SYNTHETIC_BUILD_FAILURE/);
    assert.equal(called,true);assert.equal(lstatSync(path.join(root,'node_modules')).isSymbolicLink(),true);
    assert.equal(readFileSync(path.join(root,'vercel.json'),'utf8'),config);assert.equal(readFileSync(path.join(root,'.vercel/project.json'),'utf8'),project);assert.equal(readFileSync(path.join(root,'.vercel/.env.preview.local'),'utf8'),'OLD_TEST_PUBLIC=1\n');
    assert.equal(readdirSync(root).some(name=>name.startsWith('.kraken-chat-test-build-')),false);
  }finally{rmSync(root,{recursive:true,force:true});}
});
