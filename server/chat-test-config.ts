import {chatCloudTestOrigin,isChatCloudTestProjectId,type ChatTestCapability,ChatTestConfigurationError} from '../src/chat/test-config.ts';
const configurations=new WeakSet<object>();
export interface ChatCloudTestServerConfig extends ChatTestCapability {allowedEmails:readonly string[]}
const mailbox=(value:unknown)=>typeof value==='string'&&value===value.trim().toLowerCase()&&/^[-._+a-z0-9]+@[-a-z0-9.]+\.[a-z]{2,}$/.test(value);
/** An explicit cloud TEST configuration cannot inherit a live project's credentials. */
export function readChatCloudTestServerConfig(env:NodeJS.ProcessEnv=process.env):ChatCloudTestServerConfig|null {
  if(env.KRAKEN_CHAT_TEST_ENABLED!=='true')return null;
  if(env.VERCEL_ENV==='production'||env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST)throw new ChatTestConfigurationError('CHAT_TEST_CLOUD_ENVIRONMENT_REQUIRED');
  const projectId=env.KRAKEN_CHAT_TEST_PROJECT_ID;
  if(!isChatCloudTestProjectId(projectId)||env.BOOKING_FIREBASE_PROJECT_ID!==projectId)throw new ChatTestConfigurationError('CHAT_TEST_PROJECT_MISMATCH');
  const databaseId=env.KRAKEN_CHAT_TEST_DATABASE_ID||'';
  if((databaseId!=='(default)'&&!/^chat-test-[a-z0-9-]{1,40}$/.test(databaseId))||env.BOOKING_FIREBASE_DATABASE_ID!==databaseId)throw new ChatTestConfigurationError('CHAT_TEST_DATABASE_MISMATCH');
  const origin=chatCloudTestOrigin(env.KRAKEN_CHAT_TEST_ORIGIN);
  if(chatCloudTestOrigin(env.APP_URL)!==origin)throw new ChatTestConfigurationError('CHAT_TEST_ORIGIN_MISMATCH');
  if(env.PAYREXX_MODE!=='test'||env.BOOKING_ENABLED!=='true'||env.PAYREXX_API_SECRET||env.PAYREXX_INSTANCE||env.RESEND_API_KEY||env.RESEND_SCHEDULING_API_KEY)throw new ChatTestConfigurationError('CHAT_TEST_LIVE_PROVIDER_FORBIDDEN');
  if((env.BOOKING_TOKEN_SECRET||'').length<32)throw new ChatTestConfigurationError('CHAT_TEST_CAPTURE_SECRET_REQUIRED');
  // Existing booking initialization accepts an explicit TEST service account. Do
  // not let application-default discovery silently select another project.
  let account:any;try{account=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON||'');}catch{throw new ChatTestConfigurationError('CHAT_TEST_SERVICE_ACCOUNT_REQUIRED');}
  if(account?.type!=='service_account'||account.project_id!==projectId||typeof account.client_email!=='string'||!account.client_email.endsWith('@'+projectId+'.iam.gserviceaccount.com')||typeof account.private_key!=='string'||!account.private_key.startsWith('-----BEGIN PRIVATE KEY-----'))throw new ChatTestConfigurationError('CHAT_TEST_SERVICE_ACCOUNT_REQUIRED');
  let allowedEmails:any;try{allowedEmails=JSON.parse(env.KRAKEN_CHAT_TEST_ALLOWED_EMAILS||'');}catch{throw new ChatTestConfigurationError('CHAT_TEST_ACCOUNTS_REQUIRED');}
  if(!Array.isArray(allowedEmails)||!allowedEmails.length||allowedEmails.length>10||allowedEmails.some(value=>!mailbox(value))||new Set(allowedEmails).size!==allowedEmails.length)throw new ChatTestConfigurationError('CHAT_TEST_ACCOUNTS_REQUIRED');
  const config=Object.freeze({enabled:true as const,environment:'connected-test' as const,projectId,databaseId,origin,allowedEmails:Object.freeze([...allowedEmails])});
  configurations.add(config);return config;
}
export function isChatCloudTestServerConfig(config:unknown):config is ChatCloudTestServerConfig {return typeof config==='object'&&config!==null&&configurations.has(config);}
export function assertChatCloudTestDatabase(config:unknown,db:{projectId?:string;databaseId?:string}) {
  if(!isChatCloudTestServerConfig(config)||db.projectId!==config.projectId||db.databaseId!==config.databaseId)throw new ChatTestConfigurationError('CHAT_TEST_DATABASE_MISMATCH');
}
export function chatTestPublicCapability(config:ChatCloudTestServerConfig):ChatTestCapability {
  if(!isChatCloudTestServerConfig(config))throw new ChatTestConfigurationError('CHAT_TEST_CLOUD_ENVIRONMENT_REQUIRED');
  return{enabled:true,environment:'connected-test',projectId:config.projectId,databaseId:config.databaseId,origin:config.origin};
}
