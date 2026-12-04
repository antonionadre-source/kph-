import {isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';

export class ChatWhatsAppError extends Error {
  constructor(public code:string,public status=503,public definitelyNotSent=false,public permanent=false){super(code);}
}
export interface ChatWhatsAppTestPolicy {
  readonly kind:'connected-chat-whatsapp-test';readonly projectId:string;readonly origin:string;
  readonly ownerEmail:'antonionadre2@gmail.com';readonly ownerE164:string;readonly allowedEmails:readonly string[];
  readonly phoneNumberId:string;readonly wabaId:string;readonly template:string;readonly language:string;
  readonly graphVersion:string;readonly enabledAt:number;readonly dashboardUrl:string;
}
const policies=new WeakSet<object>(),transports=new WeakMap<object,ChatWhatsAppTestPolicy>();
const approvedEmails=new Set(['antonionadre2@gmail.com','antonionadre2+kraken-chat-test@gmail.com']);
const e164=/^\+[1-9]\d{7,14}$/;
const denied=():never=>{throw new ChatWhatsAppError('CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED');};

/** No default phone, generic provider token, production origin or implicit activation. */
export function readChatWhatsAppTestPolicy(config:ChatCloudTestServerConfig|null,env:NodeJS.ProcessEnv=process.env,now=Date.now()):ChatWhatsAppTestPolicy|null {
  if(env.KRAKEN_CHAT_TEST_WHATSAPP_ENABLED!=='true')return null;
  if(!isChatCloudTestServerConfig(config)||env.VERCEL_ENV==='production'||process.env.VERCEL_ENV==='production')denied();
  const origin=new URL(config.origin);
  if(origin.hostname==='krakenpfm.ch'||origin.hostname.endsWith('.krakenpfm.ch')||origin.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(origin.hostname))denied();
  if(!config.allowedEmails.includes('antonionadre2@gmail.com')||config.allowedEmails.some(email=>!approvedEmails.has(email)))denied();
  const ownerE164=env.KRAKEN_CHAT_TEST_WHATSAPP_OWNER_E164||'';
  // A separately recorded recipient verification is required, not a phone supplied by a request.
  if(!e164.test(ownerE164)||env.KRAKEN_CHAT_TEST_WHATSAPP_OWNER_VERIFIED_E164!==ownerE164||env.KRAKEN_CHAT_TEST_WHATSAPP_SENDER_IS_TEST!=='true')denied();
  const phoneNumberId=env.KRAKEN_CHAT_TEST_WHATSAPP_PHONE_NUMBER_ID||'',wabaId=env.KRAKEN_CHAT_TEST_WHATSAPP_WABA_ID||'';
  const template=env.KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE||'',language=env.KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE_LANG||'',graphVersion=env.KRAKEN_CHAT_TEST_WHATSAPP_GRAPH_VERSION||'';
  const enabledAt=Date.parse(env.KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT||'');
  if(!/^\d{5,30}$/.test(phoneNumberId)||!/^\d{5,30}$/.test(wabaId)||!/^kraken_chat_test_[a-z0-9_]{1,100}$/.test(template)||!['de','en','en_US','en_GB','es','pt_BR','pt_PT','it','fr'].includes(language)||!/^v\d{2}\.0$/.test(graphVersion)||!Number.isSafeInteger(enabledAt)||enabledAt>now||enabledAt<0)denied();
  const locale=language.split('_')[0],dashboardUrl=new URL((locale==='de'?'':`/${locale}`)+'/admin?tab=messages',origin).href;
  const policy=Object.freeze({kind:'connected-chat-whatsapp-test' as const,projectId:config.projectId,origin:origin.origin,ownerEmail:'antonionadre2@gmail.com' as const,ownerE164,allowedEmails:Object.freeze([...config.allowedEmails]),phoneNumberId,wabaId,template,language,graphVersion,enabledAt,dashboardUrl});
  policies.add(policy);return policy;
}
export const isChatWhatsAppTestPolicy=(value:unknown):value is ChatWhatsAppTestPolicy=>Boolean(value&&typeof value==='object'&&policies.has(value as object));
export function registerChatWhatsAppTestTransport(policy:ChatWhatsAppTestPolicy,transport:object){if(!isChatWhatsAppTestPolicy(policy))denied();transports.set(transport,policy);}
export const isChatWhatsAppTestTransport=(policy:ChatWhatsAppTestPolicy,transport:object)=>isChatWhatsAppTestPolicy(policy)&&transports.get(transport)===policy;
