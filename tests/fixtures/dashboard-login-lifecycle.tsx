/** Real dashboard/login components with a deferred, provider-free auth context. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import AccountDashboard from '../../components/account/AccountDashboard';
import {signInHelpText} from '../../src/auth/sign-in-help';
import {RegressionAuthContext} from './dashboard-auth-context';

if(location.hostname!=='127.0.0.1')throw Error('LOCAL_REGRESSION_ONLY');
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
const admin=new URLSearchParams(location.search).get('admin')!=='0';
const stats={googleCalls:0,passwordCalls:0,googleAborts:0,navigationCalls:0};
let pending:{reject:(error:unknown)=>void;signal?:AbortSignal}|null=null;
const fixtureError=(code:string)=>Object.assign(Error('Synthetic authentication failure'),{code});
function App(){
 const[session,setSession]=useState<any>({user:null,loading:true,resolved:false});
 async function authenticate(kind:'google'|'password',signal?:AbortSignal){
  if(kind==='google')stats.googleCalls++;else stats.passwordCalls++;
  setSession((current:any)=>({...current,loading:true}));
  let abort=()=>{};
  try{return await new Promise((_,reject)=>{
   pending={reject,signal};
   abort=()=>{stats.googleAborts++;reject(fixtureError('auth/operation-cancelled'));};
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted)abort();
  });}finally{signal?.removeEventListener('abort',abort);pending=null;setSession((current:any)=>({...current,loading:false}));}
 }
 Object.assign(window,{__dashboardAuthLifecycle:{
  setSession,stats:()=>({...stats,pending:Boolean(pending),signalAborted:pending?.signal?.aborted===true}),
  fail:(code:string)=>{if(!pending)throw Error('NO_PENDING_AUTH');pending.reject(fixtureError(code));},
  expected:(key:'unavailable'|'invalidCredentials')=>signInHelpText('es',key),
 }});
 const value={...session,login:()=>authenticate('password'),loginWithGoogle:(signal?:AbortSignal)=>authenticate('google',signal),prepareGoogleLogin:async()=>{},dedicatedGoogleLogin:false,logout:async()=>setSession({user:null,loading:false,resolved:true}),register:async()=>{throw Error('REGISTRATION_NOT_IN_FIXTURE');}};
 return <I18nProvider initialLanguage="es"><RegressionAuthContext.Provider value={value}><AccountDashboard admin={admin} onNavigate={()=>{stats.navigationCalls++;}}/></RegressionAuthContext.Provider></I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
