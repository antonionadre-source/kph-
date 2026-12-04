import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {parseEmailProofArguments,EMAIL_PROOF_SCOPE,assessEmailProofJobs,assertReadCleanupJob,safeEmailProofFailure,runEmailProof} from '../scripts/chat-connected-email-proof.mjs';

const directory=EMAIL_PROOF_SCOPE.privateDirectory;
const args=['--check','--env-file',directory+'/preview.env','--credentials-file',directory+'/test-users.json','--web-config-file','/synthetic/firebase-web-config.json','--state-file',directory+'/mail-proof-synthetic.json','--test-project',EMAIL_PROOF_SCOPE.project,'--origin',EMAIL_PROOF_SCOPE.origin,'--allow-test-recipients'];
const provider1='11111111-1111-4111-8111-111111111111',provider2='22222222-2222-4222-8222-222222222222';
function jobs(){return[{id:'customer',audience:'customer',createdAt:0,dueAt:600000,status:'queued'},{id:'owner-one',audience:'owner',createdAt:1000,dueAt:601000,status:'queued'},{id:'owner-two',audience:'owner',createdAt:2000,dueAt:602000,status:'queued'}];}

test('scope requires the exact TEST project, Preview, private files and explicit recipient gate before any IO',async()=>{
  assert.equal(parseEmailProofArguments(args).check,true);
  for(const [old,value] of [[EMAIL_PROOF_SCOPE.project,'kraken-production'],[EMAIL_PROOF_SCOPE.origin,'https://kraken.example'],[directory+'/preview.env','/tmp/preview.env']])assert.throws(()=>parseEmailProofArguments(args.map(x=>x===old?value:x)),{code:'EXPLICIT_TEST_SCOPE_REQUIRED'});
  await assert.rejects(runEmailProof(args.filter(x=>x!=='--allow-test-recipients')),{code:'EXPLICIT_TEST_SCOPE_REQUIRED'});
  assert.throws(()=>parseEmailProofArguments(args.map(x=>x==='--check'?'--prepare':x)),{code:'EXPLICIT_TEST_SCOPE_REQUIRED'});
  assert.throws(()=>parseEmailProofArguments([...args,'--work']),{code:'INVALID_PROOF_ARGUMENT'});
});

test('queued snapshots cannot establish completion and any early dispatch fails the proof',()=>{
  assert.deepEqual(assessEmailProofJobs(jobs(),599999),{allSent:false,notSentEarly:true,customerDueAt:600000,ownerGroupDueAt:601000,uniqueProviderEmails:0});
  const early=jobs();early[0]={...early[0],status:'sent',providerId:provider1,claimedAt:599999,finishedAt:600001};
  assert.throws(()=>assessEmailProofJobs(early,700000),{code:'TEST_EMAIL_SENT_EARLY'});
  const ownerEarly=jobs();ownerEarly[1]={...ownerEarly[1],status:'processing',claimedAt:600999};
  assert.throws(()=>assessEmailProofJobs(ownerEarly,701000),{code:'TEST_EMAIL_SENT_EARLY'});
});

test('two owner jobs must share one provider email, anchored to the oldest owner due time',()=>{
  const grouped=jobs().map(job=>({...job,status:'sent',claimedAt:601001,finishedAt:601002,providerId:job.audience==='customer'?provider1:provider2}));
  const result=assessEmailProofJobs(grouped,601002);assert.equal(result.allSent,true);assert.equal(result.uniqueProviderEmails,2);
  grouped[2].providerId=provider1;assert.throws(()=>assessEmailProofJobs(grouped,700000),{code:'TEST_GROUPING_MISMATCH'});
  const failed=jobs();failed[0].status='unknown';assert.throws(()=>assessEmailProofJobs(failed,700000),{code:'TEST_EMAIL_TERMINAL_FAILURE'});
});

function cleanupFixture(){
  const uid='approved-test-customer',messageId='m_000000000005';
  const job={id:crypto.createHash('sha256').update(`chat-mail-v1:${uid}:${messageId}`).digest('hex'),conversationId:uid,messageId,sequence:5,audience:'customer',isTest:true,status:'queued'};
  const conversation={id:uid,ownerUid:uid,isTest:true,customerReadSequence:5,customerReadAdminCount:3,adminReadSequence:5,adminReadCustomerCount:2};
  const message={id:messageId,conversationId:uid,ownerUid:uid,isTest:true,sequence:5,author:'admin',adminMessageCount:3,customerMessageCount:2};
  return{uid,job,conversation,message};
}
test('cleanup requires matching TEST identity, queued status and both read cursor and author count',()=>{
  const {uid,job,conversation,message}=cleanupFixture();assert.doesNotThrow(()=>assertReadCleanupJob(job,conversation,message,uid));
  for(const status of ['processing','unknown','sent','failed','cancelled'])assert.throws(()=>assertReadCleanupJob({...job,status},conversation,message,uid),{code:'TEST_CLEANUP_UNREAD_OR_INVALID_JOB'});
  for(const patch of [{customerReadSequence:4},{customerReadAdminCount:2},{ownerUid:'other-account'},{isTest:false}])assert.throws(()=>assertReadCleanupJob(job,{...conversation,...patch},message,uid),{code:'TEST_CLEANUP_UNREAD_OR_INVALID_JOB'});
  assert.throws(()=>assertReadCleanupJob({...job,isTest:false},conversation,message,uid),{code:'TEST_CLEANUP_UNREAD_OR_INVALID_JOB'});
  assert.throws(()=>assertReadCleanupJob(job,conversation,{...message,author:'customer'},uid),{code:'TEST_CLEANUP_UNREAD_OR_INVALID_JOB'});
});

test('failure output never forwards provider text, tokens, account addresses or reply routes',()=>{
  const secret=Object.assign(new Error('Bearer private-token owner@example.test reply+capability@provider.test'),{code:'provider-private-error',response:{body:'secret'}});
  assert.deepEqual(safeEmailProofFailure(secret),{code:'TEST_EMAIL_PROOF_FAILED',secretValuesPrinted:false,replyCapabilityPrinted:false});
});
