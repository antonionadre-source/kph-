import {getApps,initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {currentChatCloudTestBrowserConfig,ChatTestConfigurationError} from '../chat/test-config';
import {readChatProductionBrowserConfig,type ChatProductionBrowserConfig} from '../chat/production-config';

/** Account pages use server APIs and only need Authentication, not the Firestore/Storage clients. */
export const chatTestBrowserConfig=currentChatCloudTestBrowserConfig();
const options=chatTestBrowserConfig?.firebase||firebaseConfig;
const existing=getApps().find(candidate=>candidate.name==='[DEFAULT]');
if(existing&&chatTestBrowserConfig&&existing.options.projectId!==chatTestBrowserConfig.projectId)throw new ChatTestConfigurationError('CHAT_TEST_PROJECT_MISMATCH');
export const app=existing||initializeApp(options);
export const activeFirebaseDatabaseId=chatTestBrowserConfig?.databaseId||firebaseConfig.firestoreDatabaseId;
export const auth=getAuth(app);

// A missing chat configuration must never prevent Authentication or the dashboard.
export const chatProductionBrowserConfig:ChatProductionBrowserConfig|null=(()=>{
  if(typeof window==='undefined')return null;
  try{return readChatProductionBrowserConfig((import.meta as any).env||{},window.location.origin,firebaseConfig);}catch{return null;}
})();
