/** Explicit, isolated TEST administration. Importing this module performs no IO. */
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,mkdir,lstat,realpath,rename} from 'node:fs/promises';
import {chatCloudTestOrigin} from '../src/chat/test-config.ts';
import {isStaffIdentity} from '../src/auth/access.ts';

export const CHAT_BOOTSTRAP_PROJECT='kraken-chat-test';
export const CHAT_BOOTSTRAP_USERS=Object.freeze({owner:'antonionadre2@gmail.com',customer:'antonionadre2+kraken-chat-test@gmail.com'});
const repositoryRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export class ChatBootstrapError extends Error {constructor(public code:string){super(code);}}
const fail=(code:string):never=>{throw new ChatBootstrapError(code);};
const email=(value:any)=>typeof value==='string'?value.trim().toLowerCase():'';
export function validateChatBootstrapAccount(value:any){
  if(!value||value.type!=='service_account'||value.project_id!==CHAT_BOOTSTRAP_PROJECT||typeof value.client_email!=='string'||!value.client_email.endsWith('@'+CHAT_BOOTSTRAP_PROJECT+'.iam.gserviceaccount.com')||typeof value.private_key!=='string'||!value.private_key.startsWith('-----BEGIN PRIVATE KEY-----'))fail('TEST_SERVICE_ACCOUNT_REQUIRED');
  return value;
}
export function validateChatBootstrapUser(user:any,role:'owner'|'customer'){
  if(!user||typeof user.uid!=='string'||!/^[-_A-Za-z0-9]{1,128}$/.test(user.uid)||email(user.email)!==CHAT_BOOTSTRAP_USERS[role]||user.disabled===true)fail('UNEXPECTED_TEST_IDENTITY');
  if(role==='customer'&&user.customClaims?.admin===true)fail('TEST_CUSTOMER_ADMIN_CLAIM');
  return{uid:user.uid,email:CHAT_BOOTSTRAP_USERS[role],role,emailVerified:user.emailVerified===true,admin:isStaffIdentity({email:user.email,emailVerified:user.emailVerified===true,admin:user.customClaims?.admin})};
}
export function chatBootstrapCustomerProfile(user:any){
  const checked=validateChatBootstrapUser(user,'customer');if(!checked.emailVerified)fail('TEST_EMAIL_VERIFICATION_REQUIRED');
  return{id:checked.uid,email:checked.email,name:'Cliente Kraken TEST',phone:'',locale:'es',isTest:true,revision:1};
}
export function validateChatBootstrapLogins(value:any){
  if(value?.projectId===CHAT_BOOTSTRAP_PROJECT&&Array.isArray(value.users)){
    if(value.users.length!==2)fail('TEST_LOGIN_FILE_REQUIRED');
    const accounts:Record<string,any>={};
    for(const user of value.users){
      const role=(Object.keys(CHAT_BOOTSTRAP_USERS)as('owner'|'customer')[]).find(key=>CHAT_BOOTSTRAP_USERS[key]===email(user?.email));
      if(!role||accounts[role])fail('TEST_LOGIN_FILE_REQUIRED');
      accounts[role]={email:CHAT_BOOTSTRAP_USERS[role],password:user.password,uid:user.uid};
    }
    value={format:'kraken-chat-test-logins-v1',projectId:CHAT_BOOTSTRAP_PROJECT,accounts};
  }
  if(!value||value.format!=='kraken-chat-test-logins-v1'||value.projectId!==CHAT_BOOTSTRAP_PROJECT||!value.accounts||typeof value.accounts!=='object'||Array.isArray(value.accounts)||Object.keys(value.accounts).some(role=>!['owner','customer'].includes(role)))fail('TEST_LOGIN_FILE_REQUIRED');
  for(const[role,account]of Object.entries(value.accounts)as any){if(!account||email(account.email)!==CHAT_BOOTSTRAP_USERS[role as 'owner'|'customer']||typeof account.password!=='string'||account.password.length<16||account.password.length>256||account.uid!==null&&(typeof account.uid!=='string'||!/^[-_A-Za-z0-9]{1,128}$/.test(account.uid)))fail('TEST_LOGIN_FILE_REQUIRED');}
  return value;
}
async function privateJSON(filename:string){
  const info=await lstat(filename);if(info.isSymbolicLink()||!info.isFile()||(info.mode&0o077)!==0)fail('PRIVATE_FILE_MODE_0600_REQUIRED');
  return JSON.parse(await readFile(filename,'utf8'));
}
async function externalPrivatePath(filename:string){
  const absolute=path.resolve(filename);await mkdir(path.dirname(absolute),{recursive:true,mode:0o700});
  const parent=await realpath(path.dirname(absolute)),resolved=path.join(parent,path.basename(absolute));
  if(resolved===repositoryRoot||resolved.startsWith(repositoryRoot+path.sep))fail('TEST_SECRET_OUTPUT_OUTSIDE_REPOSITORY_REQUIRED');
  try{if((await lstat(resolved)).isSymbolicLink())fail('TEST_SECRET_SYMLINK_FORBIDDEN');}catch(error:any){if(error.code!=='ENOENT')throw error;}
  return resolved;
}
async function saveLogins(filename:string,value:any){
  validateChatBootstrapLogins(value);const target=await externalPrivatePath(filename),temporary=target+'.'+crypto.randomUUID()+'.tmp';
  await writeFile(temporary,JSON.stringify(value,null,2),{mode:0o600,flag:'wx'});await rename(temporary,target);
}
export async function seedChatBootstrapCustomerProfile(db:any,user:any){
  if(db.projectId!==CHAT_BOOTSTRAP_PROJECT||db.databaseId!=='(default)')fail('TEST_DATABASE_REQUIRED');
  const profile=chatBootstrapCustomerProfile(user),ref=db.collection('kraken_dashboard_profiles').doc(profile.id);
  return db.runTransaction(async(tx:any)=>{
    const snapshot=await tx.get(ref),previous=snapshot.data();
    if(previous){if(previous.id!==profile.id||email(previous.email)!==profile.email||previous.isTest!==true)fail('UNEXPECTED_EXISTING_PROFILE');return{created:false,uid:profile.id};}
    tx.create(ref,profile);return{created:true,uid:profile.id};
  });
}
const freshLogins=()=>({format:'kraken-chat-test-logins-v1',projectId:CHAT_BOOTSTRAP_PROJECT,accounts:{}as Record<string,any>});
function publicWebConfig(value:any){
  if(!value||value.projectId!==CHAT_BOOTSTRAP_PROJECT||value.authDomain!==CHAT_BOOTSTRAP_PROJECT+'.firebaseapp.com'||typeof value.apiKey!=='string'||!/^AIza[-_A-Za-z0-9]{20,100}$/.test(value.apiKey)||typeof value.appId!=='string'||!/^1:\d+:web:[-_A-Za-z0-9]+$/.test(value.appId)||'private_key'in value)fail('TEST_WEB_CONFIG_REQUIRED');return value;
}
async function responseJSON(response:Response){try{return await response.json();}catch{fail('TEST_INVALID_HTTP_RESPONSE');}}
export async function checkChatBootstrapLogins({auth,users,logins,web,fetcher=fetch}:{auth:any;users:Record<string,any>;logins:any;web:any;fetcher?:typeof fetch}){
  publicWebConfig(web);logins=validateChatBootstrapLogins(logins);const tokens:Record<string,string>={};
  for(const role of['customer','owner']as const){
    const checked=validateChatBootstrapUser(users[role],role),login=logins.accounts[role];
    if(!checked.emailVerified||!login||email(login.email)!==checked.email||login.uid&&login.uid!==checked.uid)fail('TEST_VERIFIED_LOGIN_REQUIRED');
    const response=await fetcher('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(web.apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:checked.email,password:login.password,returnSecureToken:true}),redirect:'error',signal:AbortSignal.timeout(15000)});
    const result=await responseJSON(response);if(!response.ok||typeof result.idToken!=='string'||result.localId!==checked.uid)fail('TEST_SIGN_IN_FAILED');
    const claims=await auth.verifyIdToken(result.idToken,true);if(claims.uid!==checked.uid||claims.aud!==CHAT_BOOTSTRAP_PROJECT||email(claims.email)!==checked.email||claims.email_verified!==true)fail('TEST_TOKEN_PROJECT_MISMATCH');
    tokens[role]=result.idToken;
  }
  return tokens;
}
async function runtimeCheck({auth,db,users,logins,web,origin,probeRules}:{auth:any;db:any;users:Record<string,any>;logins:any;web:any;origin:string;probeRules:boolean}){
  const target=chatCloudTestOrigin(origin),results:any[]=[],tokens=await checkChatBootstrapLogins({auth,users,logins,web});
  for(const role of['customer','owner']as const){
    const checked=validateChatBootstrapUser(users[role],role),headers={Authorization:'Bearer '+tokens[role],Accept:'application/json'};
    const capabilityResponse=await fetch(target+'/api/kraken-dashboard/chat/config',{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)}),capability=(await responseJSON(capabilityResponse))?.data;
    if(!capabilityResponse.ok||capability?.enabled!==true||capability.environment!=='connected-test'||capability.projectId!==CHAT_BOOTSTRAP_PROJECT||capability.databaseId!=='(default)'||capability.origin!==target)fail('TEST_RUNTIME_CAPABILITY_MISMATCH');
    const dashboardResponse=await fetch(target+'/api/kraken-dashboard/dashboard',{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)}),dashboard=(await responseJSON(dashboardResponse))?.data;
    if(!dashboardResponse.ok||dashboard?.session?.uid!==checked.uid||email(dashboard.session.email)!==checked.email||dashboard.session.role!==(role==='owner'?'admin':'customer')||!Array.isArray(dashboard.bookings)||dashboard.bookings.some((booking:any)=>booking.isTest!==true)||dashboard.capabilities?.allowedCheckoutOrigins?.length)fail('TEST_DASHBOARD_NOT_ISOLATED');
    const chatResponse=await fetch(target+'/api/kraken-dashboard/chat'+(role==='customer'?'?conversationId='+encodeURIComponent(checked.uid):''),{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)}),chat=(await responseJSON(chatResponse))?.data;
    const allowedUids=[users.owner.uid,users.customer.uid];if(!chatResponse.ok||!Array.isArray(chat?.conversations)||!Array.isArray(chat?.messages)||chat.conversations.some((row:any)=>row.isTest!==true||!allowedUids.includes(row.ownerUid))||chat.messages.some((row:any)=>row.isTest!==true||!allowedUids.includes(row.ownerUid)||role==='customer'&&row.ownerUid!==checked.uid)||role==='customer'&&chat.conversations.some((row:any)=>row.ownerUid!==checked.uid))fail('TEST_CHAT_NOT_ISOLATED');
    results.push({role,uid:checked.uid,realSignIn:true,verified:true,dashboard:true,chat:true,bookings:dashboard.bookings.length,messages:chat.messages.length});
  }
  if(probeRules){
    const base='https://firestore.googleapis.com/v1/projects/'+CHAT_BOOTSTRAP_PROJECT+'/databases/(default)/documents/';
    const forbidden=await fetch(base+'kraken_chat_conversations/'+encodeURIComponent(users.owner.uid),{headers:{Authorization:'Bearer '+tokens.customer},redirect:'error',signal:AbortSignal.timeout(15000)});if(forbidden.status!==403)fail('TEST_CROSS_ACCOUNT_RULE_NOT_DENIED');
    for(const role of['customer','owner']as const){
      const id='forbidden-probe-'+crypto.randomUUID(),relative='kraken_chat_conversations/'+users.customer.uid+'/messages/'+id;
      const response=await fetch(base+relative,{method:'PATCH',headers:{Authorization:'Bearer '+tokens[role],'Content-Type':'application/json'},body:JSON.stringify({fields:{ownerUid:{stringValue:users.customer.uid},text:{stringValue:'SYNTHETIC TEST WRITE PROBE'},isTest:{booleanValue:true}}}),redirect:'error',signal:AbortSignal.timeout(15000)});
      if(response.ok){await db.doc(relative).delete();fail('TEST_BROWSER_WRITE_RULE_OPEN');}if(response.status!==403)fail('TEST_WRITE_RULE_PROBE_INCONCLUSIVE');
    }
    results.push({crossAccountReadDenied:true,customerWriteDenied:true,ownerWriteDenied:true});
  }
  return results;
}
function argumentsFor(argv:string[]){
  const values:Record<string,string|boolean>={};const flags=new Set(['--provision-users','--seed-profile','--check-logins','--check-runtime','--probe-rules','--help']);
  const parameters=new Set(['--service-account-file','--credentials-file','--web-config-file','--origin']);
  for(let index=0;index<argv.length;index++){const key=argv[index];if(flags.has(key))values[key]=true;else if(parameters.has(key)&&argv[index+1]&&!argv[index+1].startsWith('--'))values[key]=argv[++index];else fail('UNKNOWN_BOOTSTRAP_ARGUMENT');}
  return values;
}
export async function runChatTestBootstrap(argv:string[],env:NodeJS.ProcessEnv=process.env){
  const args=argumentsFor(argv);
  if(args['--help'])return{projectId:CHAT_BOOTSTRAP_PROJECT,default:'read-only Admin SDK check',flags:['--service-account-file PATH (or FIREBASE_SERVICE_ACCOUNT_JSON env)','--provision-users --credentials-file PATH (outside repository)','--seed-profile (verified customer only)','--check-logins --credentials-file PATH --web-config-file PATH','--check-runtime --credentials-file PATH --web-config-file PATH --origin TEST_ORIGIN','--probe-rules (optional TEST-only browser write-denial probes)']};
  if(env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST)fail('REAL_TEST_CLOUD_REQUIRED');
  const account=validateChatBootstrapAccount(args['--service-account-file']?await privateJSON(String(args['--service-account-file'])):JSON.parse(env.KRAKEN_CHAT_TEST_BOOTSTRAP_SERVICE_ACCOUNT_JSON||env.FIREBASE_SERVICE_ACCOUNT_JSON||'null'));
  const[{initializeApp,cert,deleteApp},{getAuth},{getFirestore}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase-admin/firestore')]);
  const app=initializeApp({projectId:CHAT_BOOTSTRAP_PROJECT,credential:cert(account)},'kraken-chat-bootstrap-'+crypto.randomUUID()),auth=getAuth(app),db=getFirestore(app,'(default)');
  const report:any={projectId:CHAT_BOOTSTRAP_PROJECT,mode:args['--provision-users']||args['--seed-profile']?'explicit-test-bootstrap':'read-only-cloud-check',users:{},emailsSent:0,bookingsCreated:0};
  try{
    let logins:any=freshLogins(),credentialsPath=args['--credentials-file']?await externalPrivatePath(String(args['--credentials-file'])):null;
    if(credentialsPath){try{logins=validateChatBootstrapLogins(await privateJSON(credentialsPath));}catch(error:any){if(error.code!=='ENOENT')throw error;}}
    if(args['--provision-users']&&!credentialsPath)fail('PRIVATE_LOGIN_OUTPUT_REQUIRED');
    const users:Record<string,any>={};
    for(const role of['owner','customer']as const){
      let user:any;try{user=await auth.getUserByEmail(CHAT_BOOTSTRAP_USERS[role]);}catch(error:any){if(error.code!=='auth/user-not-found')throw error;}
      if(!user&&args['--provision-users']){
        const password=crypto.randomBytes(30).toString('base64url')+'aA1!';
        logins.accounts[role]={email:CHAT_BOOTSTRAP_USERS[role],uid:null,password,creation:'pending'};await saveLogins(credentialsPath!,logins);
        try{user=await auth.createUser({email:CHAT_BOOTSTRAP_USERS[role],password,displayName:role==='owner'?'Propietario Kraken TEST':'Cliente Kraken TEST',emailVerified:false,disabled:false});}
        catch(error:any){if(['auth/insufficient-permission','auth/internal-error'].includes(error.code))fail('AUTH_BOOTSTRAP_PERMISSION_REQUIRED');throw error;}
        logins.accounts[role]={...logins.accounts[role],uid:user.uid,creation:'created'};await saveLogins(credentialsPath!,logins);
        report.users[role]={...validateChatBootstrapUser(user,role),created:true};
      }else report.users[role]=user?{...validateChatBootstrapUser(user,role),created:false}:{exists:false};
      if(user)users[role]=user;
    }
    const customer=users.customer;
    const probe=await db.collection('kraken_chat_conversations').limit(1).get();
    if(probe.docs.some(doc=>doc.data().isTest!==true))fail('UNEXPECTED_NON_TEST_CHAT_DATA');
    report.firestore={read:true,query:true,sampleCount:probe.size};
    if(customer){const snapshot=await db.collection('kraken_dashboard_profiles').doc(customer.uid).get();report.customerProfile={exists:snapshot.exists};}
    if(args['--seed-profile'])report.customerProfile=customer?.emailVerified?await seedChatBootstrapCustomerProfile(db,customer):{created:false,reason:'TEST_EMAIL_VERIFICATION_REQUIRED'};
    report.ready=Boolean(users.owner?.emailVerified===true&&customer?.emailVerified===true&&!users.owner?.disabled&&!customer?.disabled);
    if(args['--check-runtime']||args['--check-logins']){
      if(!credentialsPath||!args['--web-config-file']||args['--check-runtime']&&!args['--origin']||!report.ready)fail('VERIFIED_TEST_RUNTIME_INPUTS_REQUIRED');
      const web=publicWebConfig(JSON.parse(await readFile(String(args['--web-config-file']),'utf8')));
      if(args['--check-runtime'])report.runtime=await runtimeCheck({auth,db,users,logins,web,origin:String(args['--origin']),probeRules:args['--probe-rules']===true});
      else{await checkChatBootstrapLogins({auth,users,logins,web});report.logins={owner:true,customer:true,revocationChecked:true,tokenProject:CHAT_BOOTSTRAP_PROJECT};if(args['--probe-rules'])fail('RUNTIME_CHECK_REQUIRED');}
    }else if(args['--probe-rules'])fail('RUNTIME_CHECK_REQUIRED');
    return report;
  }finally{await db.terminate();await deleteApp(app);}
}
function safeFailure(error:any){
  if(error instanceof ChatBootstrapError)return error.code;
  return new Set(['auth/insufficient-permission','auth/invalid-credential','auth/project-not-found','auth/configuration-not-found','auth/too-many-requests','app/invalid-credential','ENOENT','EACCES']).has(error?.code)?error.code:'TEST_BOOTSTRAP_CHECK_FAILED';
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  runChatTestBootstrap(process.argv.slice(2)).then(report=>{process.stdout.write(JSON.stringify(report,null,2)+'\n');if(report.ready===false)process.exitCode=2;},error=>{process.stderr.write(JSON.stringify({ok:false,code:safeFailure(error)})+'\n');process.exitCode=1;});
}
