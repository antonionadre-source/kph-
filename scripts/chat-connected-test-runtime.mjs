import assert from 'node:assert/strict';
import {readFileSync,existsSync,realpathSync,lstatSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {materializeVercelRuntime,verifyRuntimeClosure} from './materialize-vercel-runtime.mjs';

const approvedProject='prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q';
const within=(base,file)=>{const relative=path.relative(base,file);return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);};

/** Guard generated TEST output, without changing the original build/deploy pipeline. */
export function assertConnectedTestRuntime(root,{materialized=false}={}){
  root=realpathSync(root);const output=path.join(root,'.vercel/output'),directory=path.join(output,'functions/index.func');
  assert.equal(JSON.parse(readFileSync(path.join(output,'builds.json'),'utf8')).target,'preview','PREVIEW_RUNTIME_REQUIRED');
  const outputConfig=JSON.parse(readFileSync(path.join(output,'config.json'),'utf8'));
  assert.equal(outputConfig.version,3,'BUILD_OUTPUT_V3_REQUIRED');assert.deepEqual(outputConfig.crons||[],[],'TEST_CRONS_MUST_BE_EMPTY');
  const config=JSON.parse(readFileSync(path.join(directory,'.vc-config.json'),'utf8'));
  assert.equal(config.framework?.slug,'express','EXPRESS_RUNTIME_REQUIRED');assert.equal(config.handler,'server.js','EXPECTED_SERVER_ENTRY_REQUIRED');
  assert.deepEqual(config.environment||{},{},'NO_INLINE_RUNTIME_CREDENTIALS_ALLOWED');
  for(const [source,target] of Object.entries(config.filePathMap||{})){
    if(source==='node_modules'&&target==='node_modules'&&!materialized)continue;
    if(source==='node_modules')throw Error('WORKSPACE_DEPENDENCY_MAP_FORBIDDEN');
    if(typeof target!=='string'||path.isAbsolute(target)||!within(root,path.resolve(root,target)))throw Error('RUNTIME_FILE_MAP_ESCAPES_PROJECT');
    const physical=path.resolve(root,target);
    if(!existsSync(physical)||!within(root,realpathSync(physical)))throw Error('RUNTIME_FILE_MAP_ESCAPES_PROJECT');
  }
  if(materialized){const modules=path.join(directory,'node_modules');if(!existsSync(modules)||lstatSync(modules).isSymbolicLink())throw Error('PHYSICAL_RUNTIME_DEPENDENCIES_REQUIRED');}
  return{root,output,directory,handler:path.join(directory,'server.js')};
}

/** No network services or credentials: import actual output with resolution confined to it. */
export function smokeConnectedTestRuntime(root){
  const artifact=assertConnectedTestRuntime(root,{materialized:true});
  const source=`
    import {registerHooks} from 'node:module';
    import {realpathSync} from 'node:fs';
    import path from 'node:path';
    import {fileURLToPath,pathToFileURL} from 'node:url';
    const base=realpathSync(process.cwd());
    registerHooks({resolve(specifier,context,next){const result=next(specifier,context);if(result.url.startsWith('file:')){const file=realpathSync(fileURLToPath(result.url)),relative=path.relative(base,file);if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))throw Error('RUNTIME_IMPORT_ESCAPES_FUNCTION');}else if(!result.url.startsWith('node:'))throw Error('UNEXPECTED_RUNTIME_IMPORT');return result;}});
    const {default:app}=await import(pathToFileURL(path.join(base,'server.js')).href);
    for(const sdk of ['firebase-admin/app','firebase-admin/auth','firebase-admin/firestore','svix'])await import(sdk);
    const server=await new Promise(resolve=>{const listening=app.listen(0,'127.0.0.1',()=>resolve(listening));});
    try{const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/health');if(response.status!==200||(await response.json()).status!=='ok')throw Error('LOCAL_RUNTIME_HEALTH_FAILED');}
    finally{await new Promise(resolve=>server.close(resolve));}
    console.log('CONTAINED_TEST_RUNTIME_OK');
  `;
  const env={VERCEL:'1',VERCEL_ENV:'preview',NODE_ENV:'production',BOOKING_ENABLED:'false',APP_URL:'https://kpfm-chat-test-20261203.vercel.app'};
  for(const key of ['PATH','HOME','TMPDIR','TEMP','TMP','LANG','SYSTEMROOT'])if(process.env[key])env[key]=process.env[key];
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],{cwd:artifact.directory,env,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  if(result.status!==0||!result.stdout.includes('CONTAINED_TEST_RUNTIME_OK')){
    // Only code/category is reported. Never publish response bodies, environment or tokens.
    const text=(result.stderr||'')+(result.stdout||''),code=/ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|RUNTIME_IMPORT_ESCAPES_FUNCTION|LOCAL_RUNTIME_HEALTH_FAILED|UNEXPECTED_RUNTIME_IMPORT/.exec(text)?.[0]||'RUNTIME_IMPORT_SMOKE_FAILED';
    throw Object.assign(new Error(code),{code});
  }
  return{actualServerImported:true,firebaseAdminImported:true,svixImported:true,containedResolution:true,localHealthStatus:200,providerRequests:0};
}

export async function materializeConnectedTestRuntime(root,{testProject,nftModule,trace,apply=false,maxBytes=100*1024*1024}={}){
  assert.equal(testProject,approvedProject,'EXPLICIT_APPROVED_TEST_PROJECT_REQUIRED');assertConnectedTestRuntime(root);
  const result=await materializeVercelRuntime(root,{nftModule,trace,dryRun:!apply,maxBytes});
  if(!apply)return result;
  assertConnectedTestRuntime(root,{materialized:true});
  return{...result,...verifyRuntimeClosure(root),smoke:smokeConnectedTestRuntime(root)};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),options={};
  try{
    while(args.length){const key=args.shift();if(key==='--apply')options.apply=true;else if(['--test-project','--nft'].includes(key)&&args.length)options[key==='--nft'?'nftModule':'testProject']=args.shift();else throw Error('INVALID_TEST_RUNTIME_ARGUMENT');}
    const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
    console.log(JSON.stringify(await materializeConnectedTestRuntime(root,options),null,2));
  }catch(error){console.error('TEST runtime packaging failed:',/^[A-Z_0-9]+$/.test(error.code||'')?error.code:'RUNTIME_PACKAGING_REVIEW_REQUIRED');process.exitCode=1;}
}
