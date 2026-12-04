import {DashboardError} from './dashboard-domain.ts';
import {assertChatCloudTestDatabase,isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';

import {KRAKEN_PRODUCTION_FIREBASE_PROJECT,KRAKEN_PRODUCTION_CHAT_DATABASE,KRAKEN_PRODUCTION_CHAT_ORIGIN} from '../src/chat/production-config.ts';
export const CHAT_PRODUCTION_PROJECT=KRAKEN_PRODUCTION_FIREBASE_PROJECT;
export const CHAT_PRODUCTION_DATABASE=KRAKEN_PRODUCTION_CHAT_DATABASE;
export const CHAT_PRODUCTION_ORIGIN=KRAKEN_PRODUCTION_CHAT_ORIGIN;
export const CHAT_PRODUCTION_SUPABASE_URL='https://tuehmtwzwcgptcdhwfok.supabase.co';
export interface ChatProductionServerConfig {readonly enabled:true;readonly environment:'production';readonly projectId:string;readonly databaseId:string;readonly origin:string}
export type ChatServerConfig=ChatCloudTestServerConfig|ChatProductionServerConfig;
const configs=new WeakSet<object>();
const denied=()=>{throw new DashboardError('CHAT_PRODUCTION_CONFIGURATION_REQUIRED',503);};
/** Production must explicitly opt in to the existing Kraken identity and database. */
export function readChatProductionServerConfig(env:NodeJS.ProcessEnv=process.env):ChatProductionServerConfig|null {
 if(env.KRAKEN_CHAT_PRODUCTION_ENABLED!=='true')return null;
 if(env.KRAKEN_CHAT_TEST_ENABLED==='true'||env.VERCEL_ENV!=='production'||env.FIRESTORE_EMULATOR_HOST||env.FIREBASE_AUTH_EMULATOR_HOST||env.BOOKING_FIREBASE_PROJECT_ID!==CHAT_PRODUCTION_PROJECT||env.BOOKING_FIREBASE_DATABASE_ID!==CHAT_PRODUCTION_DATABASE||env.APP_URL!==CHAT_PRODUCTION_ORIGIN||env.BOOKING_ENABLED!=='true'||env.PAYREXX_MODE!=='live'||(env.BOOKING_TOKEN_SECRET||'').length<32||env.KRAKEN_CHAT_TEST_WHATSAPP_ENABLED==='true')denied();
 const config=Object.freeze({enabled:true as const,environment:'production' as const,projectId:CHAT_PRODUCTION_PROJECT,databaseId:CHAT_PRODUCTION_DATABASE,origin:CHAT_PRODUCTION_ORIGIN});configs.add(config);return config;
}
export const isChatProductionServerConfig=(value:unknown):value is ChatProductionServerConfig=>!!value&&typeof value==='object'&&configs.has(value as object);
export const isChatServerConfig=(value:unknown):value is ChatServerConfig=>isChatCloudTestServerConfig(value)||isChatProductionServerConfig(value);
export function assertChatServerDatabase(config:unknown,db:{projectId?:string;databaseId?:string}){
 if(isChatCloudTestServerConfig(config))return assertChatCloudTestDatabase(config,db);
 if(!isChatProductionServerConfig(config)||db.projectId!==config.projectId||db.databaseId!==config.databaseId)throw new DashboardError('CHAT_PRODUCTION_DATABASE_MISMATCH',503);
}
export const chatConfigIsTest=(config:ChatServerConfig)=>!isChatProductionServerConfig(config);

export function validChatRuntimeMode(runtime:{mode:string;config?:unknown}){return runtime.mode==='test'||runtime.mode==='live'&&isChatProductionServerConfig(runtime.config);}

export function chatBookingInScope(booking:any,isTest:boolean){return isTest?booking?.mode==='test'||booking?.isTest===true||booking?.dashboard?.isTest===true:booking?.mode==='live'&&booking?.isTest!==true&&booking?.dashboard?.isTest!==true;}
