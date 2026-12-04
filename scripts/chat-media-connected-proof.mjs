/** Explicit HTTP proof against two approved TEST accounts. Importing performs no IO. */
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,lstat,realpath,mkdir} from 'node:fs/promises';
import dotenv from 'dotenv';
import {Jimp,JimpMime} from 'jimp';
import exifParser from 'exif-parser';
import {validateConnectedTestDeployment} from './chat-connected-test-preflight.mjs';
import {validateChatBootstrapAccount,validateChatBootstrapLogins,validateChatBootstrapUser,checkChatBootstrapLogins} from './chat-test-bootstrap.ts';
import {assertReadCleanupJob} from './chat-connected-email-proof.mjs';
import {readChatMediaConfig,verifyChatMediaToken} from '../server/chat-media-config.ts';
import {createChatSupabaseStorage} from '../server/chat-media-supabase.ts';

export const MEDIA_PROOF_SCOPE=Object.freeze({project:'kraken-chat-test',origin:'https://kpfm-chat-test-20261203.vercel.app',supabase:'https://utiwuwuprsrmaktciklx.supabase.co',bucket:'kraken-chat-private-test',privateDirectory:'/Users/Projects/.codex/private/kraken-chat-test-20261203'});
const base='/api/kraken-dashboard/chat';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const requireTrue=(value,code)=>{if(!value)fail(code);};
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
export function parseMediaProofArguments(argv){
 const result={},values=new Set(['--env-file','--credentials-file','--evidence-file','--test-project','--origin','--ack-test-writes']);
 for(let i=0;i<argv.length;i++){const flag=argv[i];if(['--check','--run'].includes(flag)&&!result[flag.slice(2)])result[flag.slice(2)]=true;else if(values.has(flag)&&argv[i+1]&&!argv[i+1].startsWith('--')&&!result[flag.slice(2)])result[flag.slice(2)]=argv[++i];else fail('MEDIA_PROOF_ARGUMENTS_REQUIRED');}
 if(Number(!!result.check)+Number(!!result.run)!==1||result['test-project']!==MEDIA_PROOF_SCOPE.project||result.origin!==MEDIA_PROOF_SCOPE.origin||result['env-file']!==path.join(MEDIA_PROOF_SCOPE.privateDirectory,'preview.env')||result['credentials-file']!==path.join(MEDIA_PROOF_SCOPE.privateDirectory,'test-users.json')||!path.isAbsolute(result['evidence-file']||'')||result.run&&result['ack-test-writes']!==MEDIA_PROOF_SCOPE.project)fail('MEDIA_PROOF_SCOPE_REQUIRED');
 return result;
}
async function privateText(filename){
 const directory=path.dirname(filename),parent=await lstat(directory),file=await lstat(filename);
 requireTrue(directory===MEDIA_PROOF_SCOPE.privateDirectory&&parent.isDirectory()&&!parent.isSymbolicLink()&&!(parent.mode&0o077)&&await realpath(directory)===directory,'MEDIA_PROOF_PRIVATE_DIRECTORY_REQUIRED');
 requireTrue(file.isFile()&&!file.isSymbolicLink()&&(file.mode&0o777)===0o600&&await realpath(filename)===filename,'MEDIA_PROOF_PRIVATE_FILE_REQUIRED');return readFile(filename,'utf8');
}
async function configuration(options){
 for(const key of['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','GOOGLE_APPLICATION_CREDENTIALS','BOOKING_USE_APPLICATION_DEFAULT'])requireTrue(!process.env[key],'MEDIA_PROOF_INHERITED_CONFIG_FORBIDDEN');
 const env=dotenv.parse(await privateText(options['env-file'])),deployment=validateConnectedTestDeployment(env),logins=validateChatBootstrapLogins(JSON.parse(await privateText(options['credentials-file']))),account=validateChatBootstrapAccount(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON)),media=readChatMediaConfig(env,deployment.server);
 requireTrue(media?.provider==='supabase'&&media.supabaseUrl===MEDIA_PROOF_SCOPE.supabase&&media.bucket===MEDIA_PROOF_SCOPE.bucket&&deployment.server.origin===MEDIA_PROOF_SCOPE.origin,'MEDIA_PROOF_PRIVATE_STORAGE_REQUIRED');
 requireTrue(logins.accounts.owner?.uid&&logins.accounts.customer?.uid&&logins.accounts.owner.uid!==logins.accounts.customer.uid,'MEDIA_PROOF_IDENTITIES_REQUIRED');
 return{env,deployment,logins,account,media,web:deployment.browser.firebase};
}
/** A generated checkerboard, with a real TIFF/GPS IFD and an independent XMP APP1. */
export async function syntheticPhotoChallenge(){
 const width=600,height=400,data=Buffer.alloc(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4,mint=(Math.floor(x/40)+Math.floor(y/40))%2;data[at]=mint?161:3;data[at+1]=mint?244:34;data[at+2]=mint?205:62;data[at+3]=255;}
 const image=new Jimp({data,width,height}),jpeg=await image.getBuffer(JimpMime.jpeg,{quality:85});
 const tiff=Buffer.alloc(142);tiff.write('II',0);tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);tiff.writeUInt16LE(2,8);
 function entry(at,tag,type,count,value){tiff.writeUInt16LE(tag,at);tiff.writeUInt16LE(type,at+2);tiff.writeUInt32LE(count,at+4);tiff.writeUInt32LE(value,at+8);}
 entry(10,0x0112,3,1,1);entry(22,0x8825,4,1,38);tiff.writeUInt16LE(4,38);entry(40,1,2,2,0x4e);entry(52,2,5,3,94);entry(64,3,2,2,0x45);entry(76,4,5,3,118);
 for(const[offset,values]of[[94,[47,42,0]],[118,[8,38,0]]])values.forEach((value,index)=>{tiff.writeUInt32LE(value,offset+index*8);tiff.writeUInt32LE(1,offset+index*8+4);});
 const exif=Buffer.concat([Buffer.from('Exif\0\0'),tiff]),xmp=Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/">SYNTHETIC GPS TEST ONLY</x:xmpmeta>');
 function segment(payload){const head=Buffer.alloc(4);head[0]=0xff;head[1]=0xe1;head.writeUInt16BE(payload.length+2,2);return Buffer.concat([head,payload]);}
 return{data:Buffer.concat([jpeg.subarray(0,2),segment(exif),segment(xmp),jpeg.subarray(2)]),width,height};
}
export function photoMetadataFlags(data){
 const result={exif:false,gps:false,xmp:false};requireTrue(Buffer.isBuffer(data)&&data[0]===0xff&&data[1]===0xd8,'MEDIA_PROOF_JPEG_REQUIRED');
 let at=2;while(at+3<data.length){requireTrue(data[at++]===0xff,'MEDIA_PROOF_JPEG_REQUIRED');while(data[at]===0xff)at++;const marker=data[at++];if(marker===0xda||marker===0xd9)break;if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;const length=data.readUInt16BE(at);requireTrue(length>=2&&at+length<=data.length,'MEDIA_PROOF_JPEG_REQUIRED');const payload=data.subarray(at+2,at+length);if(marker===0xe1){result.exif||=payload.subarray(0,6).equals(Buffer.from('Exif\0\0'));result.xmp||=payload.includes(Buffer.from('http://ns.adobe.com/xap/1.0/'));}at+=length;}
 if(result.exif){const tags=exifParser.create(data).parse().tags;result.gps=typeof tags.GPSLatitude==='number'&&typeof tags.GPSLongitude==='number';}return result;
}
async function site(pathname,options={}){
 const url=new URL(pathname,MEDIA_PROOF_SCOPE.origin);requireTrue(url.origin===MEDIA_PROOF_SCOPE.origin&&!url.username&&!url.password,'MEDIA_PROOF_SCOPE_REQUIRED');
 try{return await fetch(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});}catch{fail('MEDIA_PROOF_HTTP_FAILED');}
}
async function json(response){try{return await response.json();}catch{fail('MEDIA_PROOF_HTTP_JSON_FAILED');}}
async function checked(pathname,options={}){const response=await site(pathname,options),body=await json(response);requireTrue(response.ok&&Object.hasOwn(body,'data'),'MEDIA_PROOF_HTTP_FAILED');return body.data;}
async function capture(){const response=await site('/api/booking/config');requireTrue(response.ok,'MEDIA_PROOF_CAPTURE_REQUIRED');const rows=response.headers.getSetCookie?.()||[response.headers.get('set-cookie')||''];const cookie=rows.map(row=>row.split(';')[0]).find(row=>row.startsWith('kraken_capture='));requireTrue(cookie,'MEDIA_PROOF_CAPTURE_REQUIRED');return cookie;}
async function mutate(token,suffix,method,input,key){return checked(base+suffix,{method,headers:{Authorization:'Bearer '+token,Origin:MEDIA_PROOF_SCOPE.origin,Cookie:await capture(),'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(input)});}
async function inspectDownload(url,expected,maxSide){
 const target=new URL(url,MEDIA_PROOF_SCOPE.origin);requireTrue(target.origin===MEDIA_PROOF_SCOPE.origin&&target.pathname===base+'/media/'+expected.id+'/content'&&target.searchParams.has('token'),'MEDIA_PROOF_CAPABILITY_REQUIRED');
 const response=await site(target.href);requireTrue(response.ok&&response.headers.get('Content-Type')?.startsWith('image/jpeg')&&response.headers.get('Cache-Control')?.includes('no-store'),'MEDIA_PROOF_PHOTO_RESPONSE_REQUIRED');
 const data=Buffer.from(await response.arrayBuffer()),flags=photoMetadataFlags(data),image=await Jimp.read(data);requireTrue(!flags.exif&&!flags.gps&&!flags.xmp&&image.bitmap.width>0&&image.bitmap.height>0&&image.bitmap.width<=maxSide&&image.bitmap.height<=maxSide,'MEDIA_PROOF_METADATA_REMAINED');return data;
}
async function cancelOwnNotificationJobs(db,uid,messageId,actorUid){
 const emailId=hash(`chat-mail-v1:${uid}:${messageId}`),whatsappId=hash(`chat-whatsapp-test-v1:${uid}:${messageId}`),auditId=hash('media-proof-notifications:'+crypto.randomUUID());
 return db.runTransaction(async tx=>{
  const conversation=(await tx.get(db.collection('kraken_chat_conversations').doc(uid))).data(),message=(await tx.get(db.collection('kraken_chat_conversations').doc(uid).collection('messages').doc(messageId))).data();
  const emailRef=db.collection('kraken_chat_email_jobs').doc(emailId),waRef=db.collection('kraken_chat_whatsapp_jobs').doc(whatsappId),mail=(await tx.get(emailRef)).data(),wa=(await tx.get(waRef)).data(),rows=[];
  if(mail?.status==='queued'){assertReadCleanupJob(mail,conversation,message,uid);rows.push({ref:emailRef,value:mail});}else requireTrue(!mail||mail.status==='cancelled','MEDIA_PROOF_NOTIFICATION_ALREADY_DISPATCHED');
  if(wa?.status==='queued'){requireTrue(wa.isTest===true&&wa.id===whatsappId&&wa.conversationId===uid&&wa.messageId===messageId&&wa.sequence===message?.sequence&&message?.author==='customer'&&conversation?.adminReadSequence>=wa.sequence,'MEDIA_PROOF_NOTIFICATION_SCOPE_REQUIRED');rows.push({ref:waRef,value:wa});}else requireTrue(!wa||wa.status==='cancelled','MEDIA_PROOF_NOTIFICATION_ALREADY_DISPATCHED');
  for(const row of rows)tx.set(row.ref,{...row.value,status:'cancelled',finishedAt:Date.now(),reason:'proof_setup_already_read',setupCancellation:auditId});
  if(rows.length)tx.create(db.collection('kraken_chat_audit').doc(auditId),{id:auditId,actorUid,action:'media_proof_read_notifications_cancelled',messageId,conversationId:uid,count:rows.length,createdAt:new Date().toISOString(),isTest:true});return rows.length;
 });
}
async function saveEvidence(filename,evidence){await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,JSON.stringify(evidence,null,2)+'\n',{mode:0o600});}
export async function runMediaConnectedProof(options){
 const configurationValue=await configuration(options);if(options.check)return{testOnly:true,configurationValid:true,provider:'supabase-free',privateValuesPrinted:false};
 const evidence={format:'kraken-private-photo-http-proof-v1',testOnly:true,syntheticImageOnly:true,startedAt:new Date().toISOString(),completed:false,checks:{},cleanup:{},privateValuesPrinted:false};let stage='capability',rt,tokens,photoId,copyId,messageId,claims;
 const runId=crypto.randomUUID(),config=configurationValue.media,store=createChatSupabaseStorage(config),customer=configurationValue.logins.accounts.customer,owner=configurationValue.logins.accounts.owner;
 const paths=id=>[`chat/${customer.uid}/${id}/full.jpg`,`chat/${customer.uid}/${id}/thumb.jpg`];
 async function markBothRead(){if(!tokens||!messageId)return;const chat=await checked(base+'?conversationId='+encodeURIComponent(customer.uid),{headers:{Authorization:'Bearer '+tokens.owner}}),row=chat.conversations.find(row=>row.id===customer.uid);requireTrue(row?.isTest===true&&row.ownerUid===customer.uid,'MEDIA_PROOF_CONVERSATION_REQUIRED');for(const role of['customer','owner'])await mutate(tokens[role],'/read','POST',{conversationId:customer.uid,sequence:row.lastSequence},runId+':read:'+role+':'+row.lastSequence);evidence.cleanup.bothRead=true;evidence.cleanup.notificationJobsCancelled=(evidence.cleanup.notificationJobsCancelled||0)+await cancelOwnNotificationJobs(rt.db,customer.uid,messageId,owner.uid);}
 try{
  const capability=await checked(base+'/config');requireTrue(capability.enabled===true&&capability.projectId===MEDIA_PROOF_SCOPE.project&&capability.origin===MEDIA_PROOF_SCOPE.origin&&capability.environment==='connected-test','MEDIA_PROOF_DEPLOYMENT_REQUIRED');
  stage='verified-login';const[{initializeApp,cert,deleteApp},{getAuth},{getFirestore}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase-admin/firestore')]);const app=initializeApp({projectId:MEDIA_PROOF_SCOPE.project,credential:cert(configurationValue.account)},'media-proof-'+runId);rt={auth:getAuth(app),db:getFirestore(app,'(default)'),close:()=>deleteApp(app)};
  requireTrue(rt.db.projectId===MEDIA_PROOF_SCOPE.project&&rt.db.databaseId==='(default)','MEDIA_PROOF_SCOPE_REQUIRED');const users={};for(const role of['owner','customer']){users[role]=await rt.auth.getUser(configurationValue.logins.accounts[role].uid);requireTrue(validateChatBootstrapUser(users[role],role).emailVerified,'MEDIA_PROOF_IDENTITIES_REQUIRED');}tokens=await checkChatBootstrapLogins({auth:rt.auth,users,logins:configurationValue.logins,web:configurationValue.web});evidence.checks.realPasswordSignInBothAccounts=true;
  const mediaCapability=await checked(base+'/media/config',{headers:{Authorization:'Bearer '+tokens.customer}});requireTrue(mediaCapability.enabled===true&&mediaCapability.maxBytes===10485760&&mediaCapability.maxFiles===8,'MEDIA_PROOF_DEPLOYMENT_REQUIRED');
  await checked(base+'?conversationId='+encodeURIComponent(customer.uid),{headers:{Authorization:'Bearer '+tokens.customer}});
  await mutate(tokens.customer,'/preferences','PATCH',{emailNotifications:true},runId+':restore-email-preference');
  stage='reserve';const challenge=await syntheticPhotoChallenge(),before=photoMetadataFlags(challenge.data);requireTrue(before.exif&&before.gps&&before.xmp,'MEDIA_PROOF_CHALLENGE_REQUIRED');evidence.checks.inputContainedSyntheticExifGpsXmp=true;
  const reservation=(await mutate(tokens.customer,'/media/reservations','POST',{conversationId:customer.uid,files:[{bytes:challenge.data.length,type:'image/jpeg'}]},runId+':reserve'))[0];photoId=reservation?.id;requireTrue(/^[a-f0-9]{32}$/.test(photoId)&&reservation.url===MEDIA_PROOF_SCOPE.origin+base+'/media/upload','MEDIA_PROOF_RESERVATION_REQUIRED');
  stage='upload';const upload=await checked(reservation.url,{method:'POST',headers:{Authorization:'Bearer '+tokens.customer,Origin:MEDIA_PROOF_SCOPE.origin,Cookie:await capture(),'Content-Type':'image/jpeg','X-Kraken-Upload-Ticket':reservation.ticket},body:challenge.data});claims=verifyChatMediaToken(upload.receipt,'receipt',config.secret,Date.now());requireTrue(claims.mediaId===photoId&&claims.ownerUid===customer.uid&&claims.bucket===config.bucket&&claims.full.path===paths(photoId)[0]&&claims.thumbnail.path===paths(photoId)[1],'MEDIA_PROOF_RECEIPT_REQUIRED');evidence.checks.realAuthenticatedUpload=true;
  stage='finalize-send';const ref=await mutate(tokens.customer,'/media/'+photoId+'/finalize','POST',{receipt:upload.receipt},runId+':finalize'),message=await mutate(tokens.customer,'/messages','POST',{conversationId:customer.uid,text:'',locale:'es',photoIds:[ref.id]},runId+':photo-message');messageId=message?.id;requireTrue(message?.isTest===true&&message.author==='customer'&&message.text===''&&message.photos?.length===1&&message.photos[0].id===photoId,'MEDIA_PROOF_PHOTO_MESSAGE_REQUIRED');evidence.checks.photoOnlyMessagePersisted=true;await markBothRead();
  stage='private-download';const access=await checked(base+'/media/'+photoId+'/access',{headers:{Authorization:'Bearer '+tokens.customer}}),ownerAccess=await checked(base+'/media/'+photoId+'/access',{headers:{Authorization:'Bearer '+tokens.owner}});const full=await inspectDownload(access.src,ref,2000),thumbnail=await inspectDownload(access.thumbnail,ref,400);requireTrue(hash(full)===claims.full.sha256&&hash(thumbnail)===claims.thumbnail.sha256,'MEDIA_PROOF_HASH_MISMATCH');await inspectDownload(ownerAccess.src,ref,2000);evidence.checks.customerAndOwnerCanRead=true;evidence.checks.fullAndThumbnailAreRealJpeg=true;evidence.checks.fullAndThumbnailHaveNoExifGpsXmp=true;evidence.checks.outputBoundsVerified=true;
  const unauth=await site(base+'/media/'+photoId+'/access'),unsigned=await site(base+'/media/'+photoId+'/content');requireTrue(unauth.status===401&&[403,404].includes(unsigned.status),'MEDIA_PROOF_UNSIGNED_ACCESS_OPEN');evidence.checks.unauthenticatedMintAndUnsignedDownloadDenied=true;
  const tampered=new URL(access.src,MEDIA_PROOF_SCOPE.origin),parts=tampered.searchParams.get('token').split('.');parts[1]=(parts[1][0]==='a'?'b':'a')+parts[1].slice(1);tampered.searchParams.set('token',parts.join('.'));requireTrue([403,404].includes((await site(tampered.href)).status),'MEDIA_PROOF_TAMPER_NOT_DENIED');evidence.checks.tamperedCapabilityDenied=true;
  const publicResponse=await fetch(config.supabaseUrl+'/storage/v1/object/public/'+config.bucket+'/'+paths(photoId)[0],{redirect:'error',signal:AbortSignal.timeout(15000)});requireTrue([400,401,403,404].includes(publicResponse.status),'MEDIA_PROOF_PUBLIC_STORAGE_OPEN');evidence.checks.directPublicStorageDenied=true;
  stage='optional-property-copy';const dashboard=await checked('/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+tokens.customer}}),home=dashboard.properties?.find(row=>row.ownerId===customer.uid&&!row.archived&&/^[A-Za-z0-9_-]{1,128}$/.test(row.id));
  if(home){const copy=await mutate(tokens.owner,'/media/'+photoId+'/save-property','POST',{propertyId:home.id},runId+':copy-home');copyId=copy?.id;requireTrue(/^[a-f0-9]{32}$/.test(copyId)&&copyId!==photoId,'MEDIA_PROOF_COPY_REQUIRED');evidence.checks.existingOwnedTestPropertyCopy=true;}else evidence.checks.existingOwnedTestPropertyCopy='skipped-no-existing-owned-test-home';
  stage='delete';await mutate(tokens.customer,'/media/'+photoId,'DELETE',{},runId+':delete-source');evidence.cleanup.sourceDeleted=true;requireTrue([403,404].includes((await site(access.src)).status),'MEDIA_PROOF_DELETED_LINK_OPEN');requireTrue((await Promise.all(paths(photoId).map(value=>store.stat(value)))).every(row=>row===null),'MEDIA_PROOF_OBJECTS_REMAINED');evidence.checks.deleteInvalidatesPriorCapability=true;evidence.checks.privateSourceObjectsRemoved=true;
  if(copyId){const copyAccess=await checked(base+'/media/'+copyId+'/access',{headers:{Authorization:'Bearer '+tokens.customer}});await inspectDownload(copyAccess.src,{id:copyId},2000);evidence.checks.propertyCopySurvivesSourceDeletion=true;await mutate(tokens.owner,'/media/'+copyId,'DELETE',{},runId+':delete-copy');evidence.cleanup.propertyCopyDeleted=true;requireTrue((await Promise.all(paths(copyId).map(value=>store.stat(value)))).every(row=>row===null),'MEDIA_PROOF_OBJECTS_REMAINED');evidence.checks.privateCopyObjectsRemoved=true;}
  evidence.completed=true;
 }catch(error){evidence.failure={stage,code:/^MEDIA_PROOF_[A-Z_]+$/.test(error?.code||'')?error.code:'MEDIA_PROOF_FAILED'};}
 finally{
  try{await markBothRead();}catch{evidence.cleanup.readOrNotificationCleanupIncomplete=true;}
  if(tokens)try{await mutate(tokens.customer,'/preferences','PATCH',{emailNotifications:true},runId+':restore-email-preference');evidence.cleanup.customerEmailPreferenceRestored=true;}catch{evidence.cleanup.customerEmailPreferenceRestored=false;}
  for(const[id,role,label]of[[photoId,'customer','sourceDeleted'],[copyId,'owner','propertyCopyDeleted']])if(id&&tokens&&!evidence.cleanup[label]){try{await mutate(tokens[role],'/media/'+id,'DELETE',{},runId+':final-cleanup:'+label);evidence.cleanup[label]=true;}catch{evidence.cleanup[label]=false;}}
  if(rt)await rt.close();evidence.finishedAt=new Date().toISOString();await saveEvidence(options['evidence-file'],evidence);
 }
 return evidence;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const options=parseMediaProofArguments(process.argv.slice(2)),result=await runMediaConnectedProof(options);console.log(JSON.stringify(result));if(options.run&&!result.completed)process.exitCode=1;}
 catch(error){console.error(JSON.stringify({completed:false,testOnly:true,code:/^MEDIA_PROOF_[A-Z_]+$/.test(error?.code||'')?error.code:'MEDIA_PROOF_FAILED',privateValuesPrinted:false}));process.exitCode=1;}
}
