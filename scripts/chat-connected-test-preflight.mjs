import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,rmSync,statSync,lstatSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import {readChatCloudTestServerConfig} from '../server/chat-test-config.ts';
import {readChatCloudTestBrowserConfig} from '../src/chat/test-config.ts';
import {createConnectedChatEmailPolicy} from '../server/chat-email-connected-policy.ts';
import {makeVercelPrebuilt} from './make-vercel-prebuilt.mjs';

export const CHAT_TEST_DEPLOYMENT=Object.freeze({
  projectId:'prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q',
  orgId:'team_NvhPwM0IU7X4L2PUBlh5kRYX',
  scope:'antonionadre2-5701s-projects',
  origin:'https://kpfm-chat-test-20261203.vercel.app',
  firebaseProject:'kraken-chat-test',
  region:'fra1',
});
const publicKeys=['VITE_KRAKEN_CHAT_TEST_ENABLED','VITE_KRAKEN_CHAT_TEST_ORIGIN','VITE_KRAKEN_CHAT_TEST_DATABASE_ID','VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG'];
const safeStages=new Set(['arguments','private-env-file','configuration','build-prerequisites','public-build-cache','local-build-config','vercel-build','output-prepare-and-verify','restore-local-state','complete']);
const safeCodes=new Set(['ENOSPC','EACCES','ENOENT','EIO','EMFILE','ENFILE','ERR_ASSERTION','ERR_MODULE_NOT_FOUND','ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ETIMEDOUT']);
/** Never include message, stack, paths, expected/actual, provider payloads, or env values. */
export function safePreflightFailure(error,fallbackStage='arguments'){
  const candidate=error?.preflightStage||fallbackStage;
  return{name:['Error','AssertionError','TypeError','RangeError','SyntaxError','ChatTestConfigurationError'].includes(error?.name)?error.name:'Error',code:safeCodes.has(error?.code)?error.code:'TEST_PREFLIGHT_FAILED',stage:safeStages.has(candidate)?candidate:'arguments',secretValuesPrinted:false};
}

/** Pure validation: no provider request, login, mail, or database write. */
export function validateConnectedTestDeployment(env){
  const expected=CHAT_TEST_DEPLOYMENT,server=readChatCloudTestServerConfig(env);
  assert.ok(server,'CHAT_TEST_MUST_BE_ENABLED');
  assert.equal(server.projectId,expected.firebaseProject,'UNAPPROVED_FIREBASE_PROJECT');
  assert.equal(server.databaseId,'(default)','UNAPPROVED_FIRESTORE_DATABASE');
  assert.equal(server.origin,expected.origin,'UNAPPROVED_TEST_ORIGIN');
  assert.deepEqual([...server.allowedEmails].sort(),['antonionadre2+kraken-chat-test@gmail.com','antonionadre2@gmail.com'],'UNAPPROVED_TEST_ACCOUNTS');
  // Vercel disables require(ESM) by default. Firebase Admin Auth's current
  // jwks-rsa -> jose dependency requires this exact server-only runtime flag.
  assert.equal(env.NODE_OPTIONS,'--experimental-require-module','TEST_RUNTIME_NODE_OPTIONS_REQUIRED');
  const browser=readChatCloudTestBrowserConfig(env,expected.origin);
  assert.ok(browser,'CHAT_TEST_BROWSER_MUST_BE_ENABLED');
  assert.equal(browser.projectId,server.projectId,'BROWSER_SERVER_PROJECT_MISMATCH');
  assert.equal(browser.databaseId,server.databaseId,'BROWSER_SERVER_DATABASE_MISMATCH');
  for(const [key,value] of Object.entries(env)){
    if(key.startsWith('VITE_')&&!publicKeys.includes(key)&&value)throw Error('UNAPPROVED_PUBLIC_BUILD_VARIABLE');
    if(/^(?:FIRESTORE_EMULATOR_HOST|FIREBASE_AUTH_EMULATOR_HOST|GOOGLE_APPLICATION_CREDENTIALS|BOOKING_USE_APPLICATION_DEFAULT|PAYREXX_API_SECRET|PAYREXX_INSTANCE|RESEND_API_KEY|RESEND_SCHEDULING_API_KEY)$/.test(key)&&value)throw Error('INHERITED_PROVIDER_CONFIGURATION_FORBIDDEN');
  }
  if(env.VERCEL_PROJECT_ID)assert.equal(env.VERCEL_PROJECT_ID,expected.projectId,'UNAPPROVED_VERCEL_PROJECT');
  if(env.VERCEL_ORG_ID)assert.equal(env.VERCEL_ORG_ID,expected.orgId,'UNAPPROVED_VERCEL_SCOPE');
  if(env.KRAKEN_CHAT_TEST_EMAIL_ENABLED==='true'){
    createConnectedChatEmailPolicy({mode:'test',projectId:server.projectId,origin:server.origin,allowedRecipients:[...server.allowedEmails],ownerEmail:env.KRAKEN_CHAT_TEST_OWNER_EMAIL||'antonionadre2@gmail.com',from:env.KRAKEN_CHAT_TEST_EMAIL_FROM,replyDomain:env.KRAKEN_CHAT_TEST_REPLY_DOMAIN,deliverToPrimary:env.KRAKEN_CHAT_TEST_DELIVER_TO_PRIMARY==='true'});
    for(const key of ['KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY','KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY'])assert.match(env[key]||'',/^re_[A-Za-z0-9_-]{20,}$/,'TEST_RESEND_KEY_REQUIRED');
    assert.match(env.KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET||'',/^whsec_[A-Za-z0-9+/=]{24,}$/,'TEST_WEBHOOK_SECRET_REQUIRED');
    for(const key of ['KRAKEN_CHAT_TEST_REPLY_SECRET','KRAKEN_CHAT_TEST_CRON_SECRET'])assert.ok((env[key]||'').length>=32,'TEST_MAIL_SECRET_REQUIRED');
  }
  return {server,browser,publicBuildEnv:Object.fromEntries(publicKeys.map(key=>[key,env[key]])),emailEnabled:env.KRAKEN_CHAT_TEST_EMAIL_ENABLED==='true'};
}

/** Local vercel.json overrides remote install settings; explicitly neutralise it for TEST. */
export function connectedTestLocalBuildConfig(original){
  assert.equal(original.framework,'express','EXPRESS_BUILD_CONFIGURATION_REQUIRED');
  assert.equal(original.buildCommand,'npm run build:vercel','VERIFIED_BUILD_COMMAND_REQUIRED');
  return{...structuredClone(original),installCommand:"node -e \"console.log('Reusing reviewed TEST dependencies')\"",crons:[],regions:[CHAT_TEST_DEPLOYMENT.region]};
}

/** Local preparation only. Deploying and alias changes remain separate explicit commands. */
export function buildConnectedTest(root,configuration,cli,{run=spawnSync,prepare=makeVercelPrebuilt,onStage=()=>{}}={}){
  let stage='build-prerequisites';const setStage=value=>{stage=value;onStage(value);};setStage(stage);
  const projectFile=path.join(root,'.vercel/project.json'),cache=path.join(root,'.vercel/.env.preview.local');
  const originalProject=readFileSync(projectFile),previous=existsSync(cache)?{bytes:readFileSync(cache),mode:statSync(cache).mode&0o777}:null;
  const originalConfigFile=path.join(root,'vercel.json'),originalConfig=readFileSync(originalConfigFile);
  const temporaryConfig=path.join(root,'.kraken-chat-test-build-'+randomUUID()+'.json');
  const localConfig=connectedTestLocalBuildConfig(JSON.parse(originalConfig.toString('utf8')));
  const modules=path.join(root,'node_modules');
  for(const name of ['vite','tsx','firebase-admin','express','esbuild','dotenv'])if(!existsSync(path.join(modules,name,'package.json')))throw Error('REVIEWED_INSTALLED_DEPENDENCIES_REQUIRED');
  const dependencyLink={target:realpathSync(modules),inode:lstatSync(modules).ino,symlink:lstatSync(modules).isSymbolicLink()};
  for(const name of ['.env','.env.local','.env.production','.env.production.local'])if(existsSync(path.join(root,name)))throw Error('REMOVE_UNREVIEWED_ROOT_DOTENV_BEFORE_TEST_BUILD');
  const safeEnv={};for(const key of ['PATH','HOME','TMPDIR','TEMP','TMP','LANG','LC_ALL','SHELL','USER','LOGNAME','SYSTEMROOT','COMSPEC','CHROME_BIN'])if(process.env[key])safeEnv[key]=process.env[key];
  Object.assign(safeEnv,configuration.publicBuildEnv,{VERCEL_PROJECT_ID:CHAT_TEST_DEPLOYMENT.projectId,VERCEL_ORG_ID:CHAT_TEST_DEPLOYMENT.orgId,VERCEL_ENV:'preview',KRAKEN_PREBUILT_BUILD:'1',VERCEL_TELEMETRY_DISABLED:'1'});
  try{
    // The CLI reads this cache even when a different project is explicitly selected.
    // Only public Firebase browser configuration reaches the local build cache.
    setStage('public-build-cache');
    for(const value of Object.values(configuration.publicBuildEnv))if(typeof value!=='string'||/[\r\n']/.test(value))throw Error('INVALID_PUBLIC_CACHE_VALUE');
    writeFileSync(cache,Object.entries(configuration.publicBuildEnv).map(([key,value])=>key+"='"+value+"'").join('\n')+'\n',{mode:0o600});
    setStage('local-build-config');
    writeFileSync(temporaryConfig,JSON.stringify(localConfig,null,2)+'\n',{mode:0o600,flag:'wx'});
    const result=prepare(root,{cli,run:(executable,args,options)=>{setStage('vercel-build');const result=run(executable,[...args,'--project',CHAT_TEST_DEPLOYMENT.projectId,'--environment','preview','--local-config',temporaryConfig],{...options,env:safeEnv});if(!result.error&&result.status===0)setStage('output-prepare-and-verify');return result;}});
    return result;
  }catch(error){error.preflightStage=stage;throw error;
  }finally{
    try{
      rmSync(temporaryConfig,{force:true});
      if(previous){writeFileSync(cache,previous.bytes,{mode:previous.mode});}else rmSync(cache,{force:true});
      assert.deepEqual(readFileSync(projectFile),originalProject,'LOCAL_PROJECT_LINK_CHANGED');
      assert.deepEqual(readFileSync(originalConfigFile),originalConfig,'ORIGINAL_VERCEL_CONFIGURATION_CHANGED');
      assert.deepEqual({target:realpathSync(modules),inode:lstatSync(modules).ino,symlink:lstatSync(modules).isSymbolicLink()},dependencyLink,'INSTALLED_DEPENDENCIES_WERE_REPLACED');
    }catch(error){error.preflightStage='restore-local-state';throw error;}
  }
}

let mainStage='arguments';
async function main(){
  const args=process.argv.slice(2),options={};
  while(args.length){const flag=args.shift();if(flag==='--build')options.build=true;else if(['--env-file','--cli'].includes(flag)&&args.length)options[flag.slice(2)]=args.shift();else throw Error('USAGE: --env-file PRIVATE_TEST_DOTENV [--build --cli VERCEL_EXECUTABLE]');}
  if(!options['env-file'])throw Error('EXPLICIT_PRIVATE_TEST_ENV_FILE_REQUIRED');
  mainStage='private-env-file';const file=path.resolve(options['env-file']);if(statSync(file).mode&0o077)throw Error('TEST_ENV_FILE_MUST_HAVE_MODE_600');
  const env=dotenv.parse(readFileSync(file));mainStage='configuration';const configuration=validateConnectedTestDeployment(env);
  console.log(JSON.stringify({testOnly:true,configurationValid:true,firebaseProject:configuration.server.projectId,origin:configuration.server.origin,emailConfigured:configuration.emailEnabled,privateValuesPrinted:false}));
  if(options.build){if(!options.cli)throw Error('EXPLICIT_VERCEL_EXECUTABLE_REQUIRED');const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');console.log(JSON.stringify({prebuiltVerified:buildConnectedTest(root,configuration,path.resolve(options.cli),{onStage:value=>{mainStage=value;}})}));}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(JSON.stringify({preflightFailed:safePreflightFailure(error,mainStage)}));process.exitCode=1;});
