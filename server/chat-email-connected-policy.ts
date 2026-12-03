import {isChatCloudTestProjectId} from '../src/chat/test-config.ts';
import {senderMailbox} from './booking-email-suppression.ts';

export interface ConnectedChatEmailPolicy {
  readonly kind:'connected-chat-test';readonly projectId:string;readonly origin:string;
  readonly allowedRecipients:readonly string[];readonly deliverToPrimary:boolean;readonly ownerEmail:string;readonly from:string;readonly replyDomain:string;
}
const policies=new WeakSet<object>();
const transports=new WeakMap<object,ConnectedChatEmailPolicy>();
const approvedMailbox='antonionadre2@gmail.com';
const approvedAddresses=new Set([approvedMailbox,'antonionadre2+kraken-chat-test@gmail.com']);
const mailboxOwner=(email:string)=>{
  const address=senderMailbox(email);if(!address)return null;
  const [local,domain]=address.split('@');
  return domain==='gmail.com'?local.split('+')[0]+'@gmail.com':address;
};
function denied():never{throw Object.assign(new Error('CHAT_CONNECTED_TEST_CONFIGURATION_REQUIRED'),{code:'CHAT_CONNECTED_TEST_CONFIGURATION_REQUIRED',status:503});}
/** Explicitly scoped TEST capability. It is not a switch for the production mailer. */
export function createConnectedChatEmailPolicy(input:{mode:'test';projectId:string;origin:string;allowedRecipients:string[];ownerEmail:string;from:string;replyDomain:string;deliverToPrimary?:boolean}):ConnectedChatEmailPolicy{
  const id=input.projectId||'';
  if(input.mode!=='test'||!isChatCloudTestProjectId(id)||process.env.VERCEL_ENV==='production')denied();
  let origin:URL;try{origin=new URL(input.origin);}catch{denied();}
  const local=['localhost','127.0.0.1','[::1]'].includes(origin.hostname);
  if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||(!local&&origin.protocol!=='https:')||(local&&!['http:','https:'].includes(origin.protocol))||origin.hostname==='krakenpfm.ch'||origin.hostname.endsWith('.krakenpfm.ch'))denied();
  if(!Array.isArray(input.allowedRecipients)||input.allowedRecipients.length<1||input.allowedRecipients.length>6)denied();
  const allowed=input.allowedRecipients.map(senderMailbox);
  // Every delivery still reaches the one mailbox explicitly authorised for tests.
  if(allowed.some(address=>!address||!approvedAddresses.has(address))||new Set(allowed).size!==allowed.length)denied();
  const owner=senderMailbox(input.ownerEmail),from=senderMailbox(input.from),replyDomain=input.replyDomain?.trim().toLowerCase();
  if(!owner||!allowed.includes(owner)||!from||!['krakenpfm.ch','resend.dev'].includes(from.split('@')[1]))denied();
  if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.resend\.app|(?:chat-test|test-chat|chat-test-[a-z0-9-]+)\.krakenpfm\.ch)$/.test(replyDomain))denied();
  const policy=Object.freeze({kind:'connected-chat-test' as const,projectId:id,origin:origin.origin,allowedRecipients:Object.freeze(allowed as string[]),deliverToPrimary:input.deliverToPrimary===true,ownerEmail:owner,from:`Kraken PFM TEST <${from}>`,replyDomain});
  policies.add(policy);return policy;
}
export const isConnectedChatEmailPolicy=(value:unknown):value is ConnectedChatEmailPolicy=>Boolean(value&&typeof value==='object'&&policies.has(value as object));
export function connectedChatRecipientAllowed(policy:ConnectedChatEmailPolicy,value:unknown){return isConnectedChatEmailPolicy(policy)&&policy.allowedRecipients.includes(senderMailbox(value)||'');}
/** Gmail plus aliases in this TEST use the same authorised mailbox, not account adoption. */
export function connectedChatSenderMatches(policy:ConnectedChatEmailPolicy,expected:unknown,sender:unknown){
  const address=senderMailbox(sender);
  return connectedChatRecipientAllowed(policy,expected)&&Boolean(address&&approvedAddresses.has(address)&&mailboxOwner(address)===approvedMailbox);
}
export function registerConnectedChatTransport(policy:ConnectedChatEmailPolicy,transport:object){if(!isConnectedChatEmailPolicy(policy))denied();transports.set(transport,policy);}
export const isConnectedChatTransport=(policy:ConnectedChatEmailPolicy,transport:object)=>isConnectedChatEmailPolicy(policy)&&transports.get(transport)===policy;
