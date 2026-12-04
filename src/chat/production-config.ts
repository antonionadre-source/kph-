import type {FirebaseOptions} from 'firebase/app';
import {KRAKEN_PRODUCTION_FIREBASE_PROJECT,ChatTestConfigurationError,type ChatCloudTestBrowserConfig,type ChatTestCapability,matchingChatTestCapability} from './test-config.ts';

export {KRAKEN_PRODUCTION_FIREBASE_PROJECT};
export const KRAKEN_PRODUCTION_CHAT_DATABASE='ai-studio-c3c196d8-4523-4697-b51a-e29a8cc2483a';
export const KRAKEN_PRODUCTION_CHAT_ORIGIN='https://krakenpfm.ch';
export interface ChatProductionCapability {enabled:true;environment:'production';projectId:string;databaseId:string;origin:string}
export interface ChatProductionBrowserConfig extends ChatProductionCapability {firebase:FirebaseOptions}
export type ChatCapability=ChatTestCapability|ChatProductionCapability;
export type ChatCloudBrowserConfig=ChatCloudTestBrowserConfig|ChatProductionBrowserConfig;

/** Production never inherits a TEST project, a preview origin or an emulator. */
export function chatProductionOrigin(value:unknown):string {
  if(value!==KRAKEN_PRODUCTION_CHAT_ORIGIN)throw new ChatTestConfigurationError('CHAT_PRODUCTION_ORIGIN_REQUIRED');
  return KRAKEN_PRODUCTION_CHAT_ORIGIN;
}
export function isChatProductionCapability(value:unknown):value is ChatProductionCapability {
  const config=value as ChatProductionCapability|undefined;
  return Boolean(config?.enabled===true&&config.environment==='production'&&config.projectId===KRAKEN_PRODUCTION_FIREBASE_PROJECT&&config.databaseId===KRAKEN_PRODUCTION_CHAT_DATABASE&&config.origin===KRAKEN_PRODUCTION_CHAT_ORIGIN);
}
export function readChatProductionBrowserConfig(env:Record<string,unknown>,actualOrigin:string,firebase:FirebaseOptions&{firestoreDatabaseId?:string}):ChatProductionBrowserConfig|null {
  if(env.VITE_KRAKEN_CHAT_PRODUCTION_ENABLED!=='true')return null;
  if(env.VITE_KRAKEN_CHAT_TEST_ENABLED==='true')throw new ChatTestConfigurationError('CHAT_PRODUCTION_TEST_CONFLICT');
  const origin=chatProductionOrigin(actualOrigin);
  if(firebase.projectId!==KRAKEN_PRODUCTION_FIREBASE_PROJECT||firebase.firestoreDatabaseId!==KRAKEN_PRODUCTION_CHAT_DATABASE
    ||typeof firebase.apiKey!=='string'||!/^AIza[-_A-Za-z0-9]{20,100}$/.test(firebase.apiKey)
    ||typeof firebase.appId!=='string'||!/^1:\d+:web:[-_A-Za-z0-9]+$/.test(firebase.appId)
    ||![KRAKEN_PRODUCTION_FIREBASE_PROJECT+'.firebaseapp.com','krakenpfm.ch','auth.krakenpfm.ch'].includes(String(firebase.authDomain)))throw new ChatTestConfigurationError('CHAT_PRODUCTION_FIREBASE_CONFIG_REQUIRED');
  const {apiKey,appId,authDomain,projectId,messagingSenderId,storageBucket,measurementId}=firebase;
  return Object.freeze({enabled:true,environment:'production',projectId,databaseId:KRAKEN_PRODUCTION_CHAT_DATABASE,origin,firebase:Object.freeze({apiKey,appId,authDomain,projectId,...(messagingSenderId?{messagingSenderId}:{}),...(storageBucket?{storageBucket}:{}),...(measurementId?{measurementId}:{})})});
}
export function matchingChatCapability(config:ChatCloudBrowserConfig,capability:unknown):capability is ChatCapability {
  return config.environment==='connected-test'?matchingChatTestCapability(config,capability):isChatProductionCapability(config)&&isChatProductionCapability(capability);
}
