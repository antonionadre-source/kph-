/** Explicit real-clock TEST proof. Importing this file performs no IO or network work. */
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,lstat,realpath,rename} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import dotenv from 'dotenv';
import {validateConnectedTestDeployment,CHAT_TEST_DEPLOYMENT} from './chat-connected-test-preflight.mjs';
import {validateChatBootstrapLogins,validateChatBootstrapUser,checkChatBootstrapLogins} from './chat-test-bootstrap.ts';
import {notificationJobForMessage,CHAT_EMAIL_DELAY_MS} from '../server/chat-email.ts';

export const EMAIL_PROOF_SCOPE=Object.freeze({project:'kraken-chat-test',origin:'https://kpfm-chat-test-20261203.vercel.app',privateDirectory:'/Users/Projects/.codex/private/kraken-chat-test-20261203'});
const base='/api/kraken-dashboard/chat';
const statuses=['queued','processing','sent','cancelled','unknown','failed'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const safeCodes=new Set(['INVALID_PROOF_ARGUMENT','EXPLICIT_TEST_SCOPE_REQUIRED','PRIVATE_FILE_REQUIRED','PRIVATE_DIRECTORY_REQUIRED','PRIVATE_STATE_PATH_REQUIRED','TEST_CONFIGURATION_REQUIRED','TEST_STATE_ALREADY_EXISTS','TEST_STATE_REQUIRED','TEST_STATE_INVALID','TEST_OUTBOX_NOT_EMPTY','TEST_OUTBOX_CHANGED','TEST_RUNTIME_CAPABILITY_MISMATCH','TEST_HTTP_FAILED','TEST_HTTP_INVALID','TEST_CAPTURE_REQUIRED','TEST_MESSAGE_INVALID','TEST_JOB_INVALID','TEST_NOT_QUEUED_BEFORE_DUE','TEST_EMAIL_SENT_EARLY','TEST_EMAIL_TERMINAL_FAILURE','TEST_EMAIL_TIMEOUT','TEST_EMAIL_COUNT_MISMATCH','TEST_GROUPING_MISMATCH','TEST_CLOCK_MOVED_BACKWARD','TEST_WORKER_ALREADY_RUNNING','TEST_WORKER_STARTED_TOO_LATE','TEST_DATABASE_REQUIRED','TEST_IDENTITY_REQUIRED','TEST_PREPARATION_INCOMPLETE','TEST_CLEANUP_UNREAD_OR_INVALID_JOB']);
const fail=code=>{throw Object.assign(new Error(code),{code});};
export function safeEmailProofFailure(error){return{code:safeCodes.has(error?.code)?error.code:'TEST_EMAIL_PROOF_FAILED',secretValuesPrinted:false,replyCapabilityPrinted:false};}

export function parseEmailProofArguments(argv){
  const options={},values=new Set(['--env-file','--credentials-file','--web-config-file','--state-file','--test-project','--origin']);
  for(let i=0;i<argv.length;i++){
    const flag=argv[i];
    if(['--check','--prepare','--work','--cancel-read-test-jobs','--allow-test-recipients','--browsers-closed'].includes(flag)){if(options[flag.slice(2)])fail('INVALID_PROOF_ARGUMENT');options[flag.slice(2)]=true;}
    else if(values.has(flag)&&argv[i+1]&&!argv[i+1].startsWith('--')){if(options[flag.slice(2)])fail('INVALID_PROOF_ARGUMENT');options[flag.slice(2)]=argv[++i];}
    else fail('INVALID_PROOF_ARGUMENT');
  }
  if(['check','prepare','work','cancel-read-test-jobs'].filter(key=>options[key]).length!==1)fail('INVALID_PROOF_ARGUMENT');
  assertEmailProofScope(options);
  return options;
}
export function assertEmailProofScope(options){
  if(options['test-project']!==EMAIL_PROOF_SCOPE.project||options.origin!==EMAIL_PROOF_SCOPE.origin||options['allow-test-recipients']!==true)fail('EXPLICIT_TEST_SCOPE_REQUIRED');
  for(const key of ['env-file','credentials-file','web-config-file','state-file'])if(typeof options[key]!=='string'||!path.isAbsolute(options[key]))fail('EXPLICIT_TEST_SCOPE_REQUIRED');
  if(!options.check&&options['browsers-closed']!==true)fail('EXPLICIT_TEST_SCOPE_REQUIRED');
  if(options['env-file']!==path.join(EMAIL_PROOF_SCOPE.privateDirectory,'preview.env')||options['credentials-file']!==path.join(EMAIL_PROOF_SCOPE.privateDirectory,'test-users.json'))fail('EXPLICIT_TEST_SCOPE_REQUIRED');
}
async function privateFile(filename){
  const stat=await lstat(filename);if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o777)!==0o600||await realpath(filename)!==filename)fail('PRIVATE_FILE_REQUIRED');
  return readFile(filename,'utf8');
}
async function statePath(filename){
  const parent=path.dirname(filename),stat=await lstat(parent);
  if(parent!==EMAIL_PROOF_SCOPE.privateDirectory||!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o077)||await realpath(parent)!==parent)fail('PRIVATE_DIRECTORY_REQUIRED');
  if(!/^mail-proof-[a-z0-9-]{1,60}\.json$/.test(path.basename(filename)))fail('PRIVATE_STATE_PATH_REQUIRED');
  try{await privateFile(filename);}catch(error){if(error.code!=='ENOENT')throw error;}
}
async function saveState(filename,state){
  await statePath(filename);const temporary=filename+'.'+crypto.randomUUID()+'.tmp';
  await writeFile(temporary,JSON.stringify(state,null,2)+'\n',{mode:0o600,flag:'wx'});await rename(temporary,filename);
}
async function loadConfiguration(options){
  for(const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','GOOGLE_APPLICATION_CREDENTIALS','BOOKING_USE_APPLICATION_DEFAULT'])if(process.env[key])fail('TEST_CONFIGURATION_REQUIRED');
  await statePath(options['state-file']);
  const env=dotenv.parse(await privateFile(options['env-file']));
  let configuration,logins,web;
  try{configuration=validateConnectedTestDeployment(env);logins=validateChatBootstrapLogins(JSON.parse(await privateFile(options['credentials-file'])));web=JSON.parse(await readFile(options['web-config-file'],'utf8'));}catch{fail('TEST_CONFIGURATION_REQUIRED');}
  if(!configuration.emailEnabled||configuration.server.projectId!==EMAIL_PROOF_SCOPE.project||configuration.server.origin!==EMAIL_PROOF_SCOPE.origin||web.projectId!==EMAIL_PROOF_SCOPE.project||web.authDomain!==EMAIL_PROOF_SCOPE.project+'.firebaseapp.com')fail('TEST_CONFIGURATION_REQUIRED');
  if(!logins.accounts.owner?.uid||!logins.accounts.customer?.uid||logins.accounts.owner.uid===logins.accounts.customer.uid)fail('TEST_IDENTITY_REQUIRED');
  return{env,configuration,logins,web};
}
async function runtime(configuration){
  const [{initializeApp,cert,deleteApp},{getAuth},{getFirestore}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase-admin/firestore')]);
  const app=initializeApp({projectId:EMAIL_PROOF_SCOPE.project,credential:cert(JSON.parse(configuration.env.FIREBASE_SERVICE_ACCOUNT_JSON))},'mail-proof-'+crypto.randomUUID());
  const db=getFirestore(app,'(default)'),auth=getAuth(app);
  if(db.projectId!==EMAIL_PROOF_SCOPE.project||db.databaseId!=='(default)')fail('TEST_DATABASE_REQUIRED');
  return{db,auth,close:()=>deleteApp(app)};
}
async function counts(db){
  const result={};for(const status of statuses)result[status]=(await db.collection('kraken_chat_email_jobs').where('status','==',status).count().get()).data().count;
  return result;
}
async function jsonResponse(response){try{const data=await response.json();if(!data||typeof data!=='object')fail('TEST_HTTP_INVALID');return data;}catch{fail('TEST_HTTP_INVALID');}}
async function request(url,init={}){
  const target=new URL(url);if(target.origin!==EMAIL_PROOF_SCOPE.origin)fail('EXPLICIT_TEST_SCOPE_REQUIRED');
  let response;try{response=await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});}catch{fail('TEST_HTTP_FAILED');}
  const body=await jsonResponse(response);if(!response.ok)fail('TEST_HTTP_FAILED');return{response,body};
}
async function capability(){
  const {body}=await request(EMAIL_PROOF_SCOPE.origin+base+'/config');
  if(body.data?.enabled!==true||body.data.environment!=='connected-test'||body.data.projectId!==EMAIL_PROOF_SCOPE.project||body.data.databaseId!=='(default)'||body.data.origin!==EMAIL_PROOF_SCOPE.origin)fail('TEST_RUNTIME_CAPABILITY_MISMATCH');
}
async function mutate(token,suffix,method,input,key){
  const {response}=await request(EMAIL_PROOF_SCOPE.origin+'/api/booking/config');
  const cookies=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():[response.headers.get('set-cookie')||''];
  const cookie=cookies.map(value=>value.split(';')[0]).find(value=>value.startsWith('kraken_capture='));if(!cookie)fail('TEST_CAPTURE_REQUIRED');
  return(await request(EMAIL_PROOF_SCOPE.origin+base+suffix,{method,headers:{Authorization:'Bearer '+token,Origin:EMAIL_PROOF_SCOPE.origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(input)})).body.data;
}
async function inspectJobs(db,state){
  return Promise.all(state.jobs.map(async expected=>{
    const job=(await db.collection('kraken_chat_email_jobs').doc(expected.id).get()).data();
    if(!job||job.id!==expected.id||job.isTest!==true||job.conversationId!==state.customerUid||job.messageId!==expected.messageId||job.sequence!==expected.sequence||job.audience!==expected.audience||job.createdAt!==expected.createdAt||!Number.isFinite(job.dueAt)||job.dueAt<expected.dueAt||!statuses.includes(job.status))fail('TEST_JOB_INVALID');
    return{id:job.id,messageId:job.messageId,sequence:job.sequence,audience:job.audience,createdAt:job.createdAt,dueAt:job.dueAt,status:job.status,...(Number.isFinite(job.claimedAt)?{claimedAt:job.claimedAt}:{}),...(Number.isFinite(job.finishedAt)?{finishedAt:job.finishedAt}:{}),...(uuid.test(job.providerId||'')?{providerId:job.providerId}:{}),...(job.reason?{reason:['permanent_test_recipient_or_provider_rejection','outcome_unknown_do_not_resend','definitely_not_sent_retry','retry_limit','invalid_test_scope','already_read','notifications_disabled','invalid_test_recipient'].includes(job.reason)?job.reason:'other'}:{})};
  }));
}
/** Owner grouping is anchored to its oldest due job; newer unread jobs join it. */
export function assessEmailProofJobs(jobs,now){
  if(jobs.length!==3||jobs.filter(row=>row.audience==='customer').length!==1||jobs.filter(row=>row.audience==='owner').length!==2)fail('TEST_JOB_INVALID');
  const ownerDue=Math.min(...jobs.filter(row=>row.audience==='owner').map(row=>row.createdAt+CHAT_EMAIL_DELAY_MS));
  for(const job of jobs){
    if(!statuses.includes(job.status)||job.dueAt<job.createdAt+CHAT_EMAIL_DELAY_MS)fail('TEST_JOB_INVALID');
    const eligibleAt=job.audience==='owner'?ownerDue:job.createdAt+CHAT_EMAIL_DELAY_MS;
    if(job.status!=='queued'&&now<eligibleAt||Number.isFinite(job.claimedAt)&&job.claimedAt<eligibleAt||Number.isFinite(job.finishedAt)&&job.status==='sent'&&job.finishedAt<eligibleAt)fail('TEST_EMAIL_SENT_EARLY');
    if(['unknown','cancelled','failed'].includes(job.status))fail('TEST_EMAIL_TERMINAL_FAILURE');
  }
  const sent=jobs.every(job=>job.status==='sent');
  if(sent){
    if(jobs.some(job=>!uuid.test(job.providerId||'')||!Number.isFinite(job.finishedAt)))fail('TEST_JOB_INVALID');
    const owners=jobs.filter(job=>job.audience==='owner'),customer=jobs.find(job=>job.audience==='customer');
    if(owners[0].providerId!==owners[1].providerId||owners[0].providerId===customer.providerId)fail('TEST_GROUPING_MISMATCH');
  }
  return{allSent:sent,notSentEarly:true,customerDueAt:jobs.find(job=>job.audience==='customer').createdAt+CHAT_EMAIL_DELAY_MS,ownerGroupDueAt:ownerDue,uniqueProviderEmails:new Set(jobs.map(job=>job.providerId).filter(Boolean)).size};
}
function validateState(state,configuration){
  if(state?.format!=='kraken-chat-real-clock-email-proof-v1'||state.project!==EMAIL_PROOF_SCOPE.project||state.origin!==EMAIL_PROOF_SCOPE.origin||state.customerUid!==configuration.logins.accounts.customer.uid||state.ownerUid!==configuration.logins.accounts.owner.uid||!/^mail-proof-[a-f0-9-]{36}$/.test(state.runId)||!Array.isArray(state.jobs)||state.jobs.length!==3||!['prepared','working','complete','worker_failed'].includes(state.phase))fail('TEST_STATE_INVALID');
  for(const job of state.jobs)if(!/^[a-f0-9]{64}$/.test(job.id)||!/^m_\d{12}$/.test(job.messageId)||job.id!==crypto.createHash('sha256').update(`chat-mail-v1:${state.customerUid}:${job.messageId}`).digest('hex')||!Number.isSafeInteger(job.sequence)||job.messageId!==`m_${String(job.sequence).padStart(12,'0')}`||job.sequence<1||!Number.isFinite(job.createdAt)||job.dueAt!==job.createdAt+CHAT_EMAIL_DELAY_MS||!['customer','owner'].includes(job.audience))fail('TEST_STATE_INVALID');
  return state;
}
export function assertReadCleanupJob(job,conversation,message,customerUid){
  if(!job||job.isTest!==true||job.status!=='queued'||job.conversationId!==customerUid||conversation?.id!==customerUid||conversation.ownerUid!==customerUid||conversation.isTest!==true||message?.isTest!==true||message.ownerUid!==customerUid||message.conversationId!==customerUid||message.id!==job.messageId||message.sequence!==job.sequence||!Number.isSafeInteger(job.sequence)||job.sequence<1||!['customer','owner'].includes(job.audience)||job.id!==crypto.createHash('sha256').update(`chat-mail-v1:${customerUid}:${job.messageId}`).digest('hex'))fail('TEST_CLEANUP_UNREAD_OR_INVALID_JOB');
  const customer=job.audience==='customer',readSequence=customer?conversation.customerReadSequence:conversation.adminReadSequence,readCount=customer?conversation.customerReadAdminCount:conversation.adminReadCustomerCount,messageCount=customer?message.adminMessageCount:message.customerMessageCount;
  if(message.author!==(customer?'admin':'customer')||!Number.isSafeInteger(readSequence)||readSequence<job.sequence||!Number.isSafeInteger(readCount)||!Number.isSafeInteger(messageCount)||readCount<messageCount)fail('TEST_CLEANUP_UNREAD_OR_INVALID_JOB');
}
async function cancelReadTestJobs(options,configuration){
  try{await lstat(options['state-file']);fail('TEST_STATE_ALREADY_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
  const rt=await runtime(configuration),uid=configuration.logins.accounts.customer.uid,eventId='mail-proof-cleanup-'+crypto.randomUUID();
  try{
    for(const role of ['owner','customer'])if(!validateChatBootstrapUser(await rt.auth.getUser(configuration.logins.accounts[role].uid),role).emailVerified)fail('TEST_IDENTITY_REQUIRED');
    const before=await counts(rt.db);if(before.processing||before.unknown)fail('TEST_OUTBOX_NOT_EMPTY');
    const candidates=await rt.db.collection('kraken_chat_email_jobs').where('conversationId','==',uid).where('status','==','queued').get();
    if(before.queued!==candidates.size||candidates.size>100)fail('TEST_OUTBOX_CHANGED');
    const cancelled=await rt.db.runTransaction(async tx=>{
      const conversation=(await tx.get(rt.db.collection('kraken_chat_conversations').doc(uid))).data(),rows=[];
      for(const candidate of candidates.docs){
        const snapshot=await tx.get(candidate.ref),job=snapshot.data();
        if(!job||job.id!==snapshot.id||!/^m_\d{12}$/.test(job.messageId||''))fail('TEST_CLEANUP_UNREAD_OR_INVALID_JOB');
        const message=(await tx.get(rt.db.collection('kraken_chat_conversations').doc(uid).collection('messages').doc(job.messageId))).data();
        assertReadCleanupJob(job,conversation,message,uid);rows.push({ref:candidate.ref,job});
      }
      const finishedAt=Date.now();
      for(const {ref,job} of rows){
        tx.set(ref,{...job,status:'cancelled',finishedAt,reason:'proof_setup_already_read',setupCancellation:eventId});
        tx.create(rt.db.collection('kraken_chat_audit').doc(crypto.createHash('sha256').update(eventId+':'+job.id).digest('hex')),{id:crypto.createHash('sha256').update(eventId+':'+job.id).digest('hex'),actorUid:configuration.logins.accounts.owner.uid,action:'email_proof_setup_already_read',conversationId:uid,jobId:job.id,sequence:job.sequence,priorStatus:'queued',status:'cancelled',reason:'proof_setup_already_read',createdAt:new Date(finishedAt).toISOString(),isTest:true});
      }
      return rows.length;
    });
    const after=await counts(rt.db);if(after.queued||after.processing||after.unknown||after.cancelled-before.cancelled!==cancelled)fail('TEST_OUTBOX_CHANGED');
    const result={testOnly:true,phase:'read-job-cleanup-complete',eventId,cancelledAlreadyReadJobs:cancelled,deletedJobs:0,maintenanceCalls:0,emailProviderRequests:0,countsBefore:before,countsAfter:after,secretValuesPrinted:false,replyCapabilityPrinted:false};await saveState(options['state-file'],result);return result;
  }finally{await rt.close();}
}
async function prepare(options,configuration){
  try{await lstat(options['state-file']);fail('TEST_STATE_ALREADY_EXISTS');}catch(error){if(error.code!=='ENOENT')throw error;}
  const rt=await runtime(configuration),state={format:'kraken-chat-real-clock-email-proof-v1',project:EMAIL_PROOF_SCOPE.project,origin:EMAIL_PROOF_SCOPE.origin,runId:'mail-proof-'+crypto.randomUUID(),phase:'preparing',startedAt:Date.now(),ownerUid:configuration.logins.accounts.owner.uid,customerUid:configuration.logins.accounts.customer.uid,jobs:[],browsersClosedOperatorAssertion:true,permanentTenMinuteRunner:'pending',secretValuesPrinted:false,replyCapabilityPrinted:false};
  try{
    const users={};for(const role of ['owner','customer']){users[role]=await rt.auth.getUser(configuration.logins.accounts[role].uid);if(!validateChatBootstrapUser(users[role],role).emailVerified)fail('TEST_IDENTITY_REQUIRED');}
    const conversation=(await rt.db.collection('kraken_chat_conversations').doc(state.customerUid).get()).data();
    // An already-initialized alias avoids even the TEST legacy-booking import path.
    if(conversation?.id!==state.customerUid||conversation.ownerUid!==state.customerUid||conversation.isTest!==true||conversation.historyImported!==true)fail('TEST_PREPARATION_INCOMPLETE');
    await capability();const tokens=await checkChatBootstrapLogins({auth:rt.auth,users,logins:configuration.logins,web:configuration.web});
    state.countsBefore=await counts(rt.db);if(state.countsBefore.queued||state.countsBefore.processing||state.countsBefore.unknown)fail('TEST_OUTBOX_NOT_EMPTY');
    await saveState(options['state-file'],state);
    // The customer preferences endpoint ensures only the approved alias conversation.
    const pref=await mutate(tokens.customer,'/preferences','PATCH',{emailNotifications:true},state.runId+':preferences');
    if(pref?.emailNotifications!==true)fail('TEST_PREPARATION_INCOMPLETE');
    for(const [index,role] of ['owner','customer','customer'].entries()){
      const text=`[TEST] ${state.runId} ${role==='owner'?'unread customer notification':'unread owner group '+index}. Synthetic proof; no customer data.`;
      const before=Date.now(),message=await mutate(tokens[role],'/messages','POST',{conversationId:state.customerUid,text,bookingId:null,locale:'es'},state.runId+':message:'+index);
      if(message?.conversationId!==state.customerUid||message.ownerUid!==state.customerUid||message.isTest!==true||message.author!==(role==='owner'?'admin':'customer')||message.text!==text||Math.abs(Date.parse(message.createdAt)-before)>120000)fail('TEST_MESSAGE_INVALID');
      const job=notificationJobForMessage(message);if(!job||job.dueAt-job.createdAt!==600000)fail('TEST_JOB_INVALID');
      state.jobs.push({id:job.id,messageId:job.messageId,sequence:job.sequence,audience:job.audience,createdAt:job.createdAt,dueAt:job.dueAt});await saveState(options['state-file'],state);
    }
    const snapshot=await inspectJobs(rt.db,state);if(snapshot.some(job=>job.status!=='queued')||Date.now()>=Math.min(...snapshot.map(job=>job.dueAt)))fail('TEST_NOT_QUEUED_BEFORE_DUE');
    state.preparedAt=Date.now();state.queuedBeforeDue={observedAt:state.preparedAt,jobs:snapshot};state.phase='prepared';state.countsPrepared=await counts(rt.db);await saveState(options['state-file'],state);
    return{testOnly:true,phase:'prepared',runId:state.runId,syntheticMessages:3,queuedJobs:3,expectedProviderEmails:2,realDelayMs:600000,firstDueAt:new Date(Math.min(...snapshot.map(job=>job.dueAt))).toISOString(),secretValuesPrinted:false,replyCapabilityPrinted:false};
  }catch(error){if(state.jobs.length||state.countsBefore){state.phase='preparation_failed';state.failure=safeEmailProofFailure(error);await saveState(options['state-file'],state);}throw error;}finally{await rt.close();}
}
async function work(options,configuration){
  let state;try{state=validateState(JSON.parse(await privateFile(options['state-file'])),configuration);}catch(error){if(error.code==='ENOENT')fail('TEST_STATE_REQUIRED');throw error;}
  if(state.phase==='complete')return{testOnly:true,phase:'complete',alreadyComplete:true,...state.result};
  const earliestDue=Math.min(...state.jobs.map(job=>job.dueAt));
  if(!state.queuedBeforeDue||!state.workerStartedAt&&Date.now()>=earliestDue)fail('TEST_WORKER_STARTED_TOO_LATE');
  const lock=options['state-file']+'.worker-lock';let lockCreated=false,rt;
  try{
    try{await writeFile(lock,String(process.pid),{mode:0o600,flag:'wx'});lockCreated=true;}catch{fail('TEST_WORKER_ALREADY_RUNNING');}
    rt=await runtime(configuration);await capability();state.phase='working';state.workerStartedAt||=Date.now();state.polls||=[];await saveState(options['state-file'],state);
    const deadline=Math.max(...state.jobs.map(job=>job.dueAt))+120000;let previousWall=Date.now(),previousMono=performance.now();
    while(Date.now()<=deadline){
      const wall=Date.now(),mono=performance.now();if(wall<previousWall||Math.abs((wall-previousWall)-(mono-previousMono))>5000)fail('TEST_CLOCK_MOVED_BACKWARD');previousWall=wall;previousMono=mono;
      const before=await inspectJobs(rt.db,state),assessment=assessEmailProofJobs(before,Date.now()),beforeCounts=await counts(rt.db);
      for(const status of ['queued','processing','unknown'])if(beforeCounts[status]!==before.filter(job=>job.status===status).length)fail('TEST_OUTBOX_CHANGED');
      const startedAt=Date.now(),{body}=await request(EMAIL_PROOF_SCOPE.origin+base+'/email/maintenance',{method:'POST',headers:{Authorization:'Bearer '+configuration.env.KRAKEN_CHAT_TEST_CRON_SECRET}});
      if(body.mode!=='connected-test-resend'||![0,1,2].includes(body.sent)||body.unknown!==0)fail('TEST_HTTP_INVALID');
      const after=await inspectJobs(rt.db,state),done=assessEmailProofJobs(after,Date.now());
      state.polls.push({startedAt,finishedAt:Date.now(),sent:body.sent,unknown:body.unknown,statuses:after.map(job=>({id:job.id,status:job.status}))});state.jobsObserved=after;state.notSentEarly=true;await saveState(options['state-file'],state);
      if(done.allSent){
        if(state.polls.reduce((sum,poll)=>sum+poll.sent,0)!==2||!state.polls.some(poll=>poll.finishedAt<earliestDue&&poll.sent===0))fail('TEST_EMAIL_COUNT_MISMATCH');
        const duplicate=(await request(EMAIL_PROOF_SCOPE.origin+base+'/email/maintenance',{method:'POST',headers:{Authorization:'Bearer '+configuration.env.KRAKEN_CHAT_TEST_CRON_SECRET}})).body;
        if(duplicate.mode!=='connected-test-resend'||duplicate.sent!==0||duplicate.unknown!==0)fail('TEST_EMAIL_COUNT_MISMATCH');
        state.countsAfter=await counts(rt.db);if(state.countsAfter.sent-state.countsBefore.sent!==3||state.countsAfter.queued||state.countsAfter.processing||state.countsAfter.unknown)fail('TEST_EMAIL_COUNT_MISMATCH');
        state.phase='complete';state.completedAt=Date.now();state.result={runId:state.runId,realClock:true,syntheticMessages:3,sentJobs:3,providerEmails:done.uniqueProviderEmails,ownerMessagesGrouped:true,queuedBeforeDue:true,notSentEarly:true,polls:state.polls.length,duplicateMaintenanceSent:0,providerIds:[...new Set(after.map(job=>job.providerId))],customerDueAt:new Date(done.customerDueAt).toISOString(),ownerGroupDueAt:new Date(done.ownerGroupDueAt).toISOString(),completedAt:new Date(state.completedAt).toISOString(),countsBefore:state.countsBefore,countsAfter:state.countsAfter,mailboxDelivery:'pending separate inbox verification',actualReply:'pending separate real reply',permanentTenMinuteRunner:'pending',secretValuesPrinted:false,replyCapabilityPrinted:false};await saveState(options['state-file'],state);return{testOnly:true,phase:'complete',...state.result};
      }
      if(assessment.allSent)fail('TEST_EMAIL_COUNT_MISMATCH');
      // The real clock and server dueAt are never changed. This is a local TEST worker.
      await delay(5000);
    }
    fail('TEST_EMAIL_TIMEOUT');
  }catch(error){if(lockCreated){state.phase='worker_failed';state.failure=safeEmailProofFailure(error);await saveState(options['state-file'],state);}throw error;
  }finally{if(rt)await rt.close();if(lockCreated){const {unlink}=await import('node:fs/promises');await unlink(lock);}}
}
export async function runEmailProof(argv){
  const options=parseEmailProofArguments(argv),configuration=await loadConfiguration(options);
  if(options.check)return{testOnly:true,configurationValid:true,networkRequests:0,syntheticMessagesCreated:0,maintenanceCalls:0,project:CHAT_TEST_DEPLOYMENT.firebaseProject,origin:CHAT_TEST_DEPLOYMENT.origin,secretValuesPrinted:false,replyCapabilityPrinted:false};
  if(options['cancel-read-test-jobs'])return cancelReadTestJobs(options,configuration);
  return options.prepare?prepare(options,configuration):work(options,configuration);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))runEmailProof(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(JSON.stringify({proofFailed:safeEmailProofFailure(error)}));process.exitCode=1;});
