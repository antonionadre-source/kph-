import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { DashboardData, Gateway, PageProps } from '../../src/dashboard/types';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { Brand, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import CustomerDashboard from './CustomerDashboard';
import {ChatUnreadBadge} from './chat/ChatProvider';
import {useKrakenChat} from './chat/ChatProvider';
import {Inbox} from 'lucide-react';
import { shellText } from './dashboard-shell-copy';
import {messagesShellText} from './messages-shell-copy';
import './dashboard.css';
import './dashboard-shell-updates.css';
import './chat-shell.css';

// Owner-only views and their copy never enter the customer route's initial graph.
const AdminDashboard=lazy(()=>import('./AdminDashboard'));

export const customerTabs=[['home','home','home'],['properties','properties','home'],['bookings','bookings','orders'],['account','account','user']] as const;
export const adminTabs=[['today','today','home'],['orders','orders','orders'],['agenda','agenda','calendar'],['customers','customers','customers'],['cash','cash','cash'],['messages','messages','mail'],['settings','settings','settings']] as const;
/** An explicit home tab replaces an inherited query instead of preserving it. */
export function dashboardTabDestination(value:string,admin:boolean){return admin?`/admin${value==='today'?'':`?tab=${encodeURIComponent(value)}`}`:`/dashboard?tab=${encodeURIComponent(value)}`;}
export function customerNavigationTabs(invoicesEnabled=false){return [customerTabs[0],customerTabs[2],...(invoicesEnabled?[['invoices','bookings','cash'] as const]:[]),customerTabs[1],customerTabs[3]];}
export function dashboardTab(search:string,admin:boolean,invoicesEnabled=false,connectedMessages=false){const requested=new URLSearchParams(search).get('tab');if(admin&&connectedMessages&&requested==='contacts')return'contacts';if(!admin&&invoicesEnabled&&requested==='invoices')return'invoices';const tabs=admin?adminTabs:customerTabs;return tabs.find(item=>item[0]===requested)?.[0]||(admin?'today':'home');}
/** The owner can also use a personal area without mixing in other customers. */
export function personalDashboardData(data:DashboardData):DashboardData{
  const uid=data.session.uid,bookings=data.bookings.filter(booking=>booking.customerId===uid),ids=new Set(bookings.map(booking=>booking.id));
  const {contactEnquiries:_staffContactInbox,...personal}=data;
  return {...personal,properties:data.properties.filter(property=>property.ownerId===uid),bookings,customers:data.customers.filter(customer=>customer.id===uid),messages:data.messages.filter(message=>ids.has(message.bookingId)),audit:data.audit.filter(event=>ids.has(event.bookingId))};
}
export function AccountLanguageSelector({displayLabel=false}:{displayLabel?:boolean}={}){const {language,setLanguage}=useTranslation(),label=displayLabel?shellText(language,'displayLanguage'):accountText(language,'language');return <label className={'account-language-label'+(displayLabel?' customer-display-language':'')}><span className={displayLabel?'':'sr-only'}>{label}</span><select className="account-language" aria-label={label} value={accountLocale(language)} onChange={event=>setLanguage(event.target.value as any)}>{['de','en','es','fr','it','pt'].map(locale=><option key={locale} value={locale}>{locale.toUpperCase()}</option>)}</select></label>;}
function CalendarMini(){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Europe/Zurich',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const today={year:Number(parts.year),month:Number(parts.month)-1,day:Number(parts.day)};
  const [month,setMonth]=useState(()=>new Date(Date.UTC(today.year,today.month,1)));
  const year=month.getUTCFullYear(),number=month.getUTCMonth(),offset=(month.getUTCDay()+6)%7,count=new Date(Date.UTC(year,number+1,0)).getUTCDate();
  return <section className="mini-calendar"><h3>{t('agenda')}</h3><div className="calendar-month"><button className="icon-button" type="button" aria-label={t('previousMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number-1,1)))}><Icon name="right" className="rotate-180" size={18}/></button><span>{new Intl.DateTimeFormat(accountLocale(language),{month:'long',year:'numeric',timeZone:'UTC'}).format(month)}</span><button className="icon-button" type="button" aria-label={t('nextMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number+1,1)))}><Icon name="right" size={18}/></button></div><div className="calendar-grid">{Array.from({length:7},(_,index)=><span className="calendar-day-name" key={'name'+index}>{new Intl.DateTimeFormat(accountLocale(language),{weekday:'narrow',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,5+index)))}</span>)}{Array.from({length:offset},(_,index)=><span key={'blank'+index}/>)}{Array.from({length:count},(_,index)=><span key={index} className={year===today.year&&number===today.month&&index+1===today.day?'calendar-highlight':''}>{index+1}</span>)}</div></section>;
}
type ShellProps=Omit<PageProps,'onTabChange'> & {admin:boolean;ownerMessagesEntry?:boolean;onNavigate:(path:string)=>void;onSignOut:()=>Promise<void>;guide?:React.ReactNode;contentRef?:React.RefObject<HTMLElement|null>;invoiceSection?:{label:string;content:React.ReactNode}};
export default function DashboardShell({data,gateway,tab,admin,ownerMessagesEntry=false,onNavigate,onSignOut,refresh,notify,guide,contentRef,invoiceSection}:ShellProps){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key),[mobileOpen,setMobileOpen]=useState(false),menuRef=useRef<HTMLButtonElement>(null);
  const chat=useKrakenChat(),messagesMode=admin&&tab==='messages'&&Boolean(chat);
  const customerUi=!admin&&data.session.role==='customer';
  useEffect(()=>{if(!ownerMessagesEntry)return;const existed=document.body.classList.contains('kraken-live-chat-active');document.body.classList.add('kraken-live-chat-active');return()=>{if(!existed)document.body.classList.remove('kraken-live-chat-active');};},[ownerMessagesEntry]);
  // The host supplies both authorized data and content. Without this explicit
  // integration the published dashboard keeps its existing sections unchanged.
  const tabs=admin?chat&&(messagesMode||tab==='contacts')?[...adminTabs.slice(0,6),['contacts','messages','mail'] as const,...adminTabs.slice(6)]:adminTabs:customerUi?customerNavigationTabs(Boolean(invoiceSection)):invoiceSection?[...customerTabs,['invoices','bookings','cash'] as const]:customerTabs;
  const changeTab=(value:string)=>{setMobileOpen(false);onNavigate(dashboardTabDestination(value,admin));};
  useEffect(()=>{setMobileOpen(false);},[tab,admin]);
  useEffect(()=>{
    if(!messagesMode)return;
    const root=document.documentElement,viewport=window.visualViewport,className='kraken-messages-shell-active';
    const previousClass=document.body.classList.contains(className);
    const variables=['--kr-messages-viewport-height','--kr-messages-viewport-top'];
    const previous=variables.map(name=>({name,value:root.style.getPropertyValue(name),priority:root.style.getPropertyPriority(name)}));
    const update=()=>{
      const height=viewport?.height&&Number.isFinite(viewport.height)?viewport.height:window.innerHeight;
      const offset=Number.isFinite(viewport?.offsetTop)?viewport!.offsetTop:0;
      root.style.setProperty(variables[0],`${Math.max(1,Math.round(height))}px`);
      root.style.setProperty(variables[1],`${Math.max(0,Math.round(offset))}px`);
    };
    document.body.classList.add(className);update();
    viewport?.addEventListener('resize',update);viewport?.addEventListener('scroll',update);
    window.addEventListener('resize',update);window.addEventListener('orientationchange',update);
    return()=>{
      viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);
      window.removeEventListener('resize',update);window.removeEventListener('orientationchange',update);
      previous.forEach(({name,value,priority})=>value?root.style.setProperty(name,value,priority):root.style.removeProperty(name));
      if(!previousClass)document.body.classList.remove(className);
    };
  },[messagesMode]);
  useEffect(()=>{if(!mobileOpen)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMobileOpen(false);menuRef.current?.focus();}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[mobileOpen]);
  const initials=data.session.name.trim().split(/\s+/).map(value=>value[0]).slice(0,2).join('')||data.session.email[0]||'K';
  const profile=<div className="profile-chip"><span className="avatar" aria-hidden="true">{initials}</span><span><b>{data.session.name||data.session.email}</b><small>{t(admin||ownerMessagesEntry?'owner':'customer')}</small></span></div>;
  const nav=(mobile=false,compact=false)=>tabs.map(([id,label,icon])=>{const name=id==='contacts'?messagesShellText(language,'contacts'):id==='invoices'?invoiceSection!.label:customerUi&&id==='home'?shellText(language,'home'):t(label);return <button key={id} type="button" className={tab===id?'active':''} title={compact?name:undefined} aria-label={compact?name:undefined} aria-current={tab===id?'page':undefined} onClick={()=>changeTab(id)}>{id==='contacts'?<Inbox size={20} strokeWidth={1.8} aria-hidden="true"/>:<Icon name={icon}/>}<span className={compact?'sr-only':undefined}>{name}</span>{id==='messages'&&<ChatUnreadBadge/>}</button>;});
  return <><a className="skip-link" href="#account-main">{t('skip')}</a><div className={admin?'admin-shell'+(messagesMode?' is-messages-shell':''):'customer-shell'+(customerUi?' customer-area-shell':'')+(invoiceSection?' with-invoices':'')}>
    {messagesMode?<aside className="messages-rail" aria-label={t('owner')}><a className="messages-rail-brand" title="Kraken" aria-label="Kraken" href={publicHref('/admin',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/admin');}}}><img src="/favicon-96x96.png" alt="" width="36" height="36"/></a><nav aria-label={t('owner')}>{nav(false,true)}</nav><div className="messages-rail-tools"><AccountLanguageSelector/><a className="messages-rail-action" title={t('space')} aria-label={t('space')} href={publicHref('/dashboard',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/dashboard');}}}><Icon name="user"/></a><button className="messages-rail-action" type="button" title={t('logout')} aria-label={t('logout')} onClick={()=>void onSignOut()}><Icon name="logout"/></button></div></aside>:admin?<aside className={`sidebar ${mobileOpen?'open':''}`} id="account-mobile-menu"><Brand href={publicHref('/admin',language)}/><nav aria-label={t('owner')}>{nav()}</nav><CalendarMini/><div className="sidebar-profile">{profile}<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')}><Icon name="logout"/></button></div><AccountLanguageSelector/><a href={publicHref('/dashboard',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/dashboard');}}}>{t('space')}</a></aside>:<header className="customer-header"><Brand light compact={customerUi}/><nav className="customer-desktop-nav" aria-label={t('space')}>{nav()}</nav><div className="header-profile">{!customerUi&&<AccountLanguageSelector/>}{profile}{!customerUi&&<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')}><Icon name="logout"/></button>}</div>{!customerUi&&<button ref={menuRef} className="mobile-menu icon-button" type="button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button>}</header>}
    {admin&&!messagesMode&&<header className="admin-mobile-header"><Brand href={publicHref('/admin',language)}/><AccountLanguageSelector/><button ref={menuRef} type="button" className="icon-button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button></header>}
    {mobileOpen&&<button className="menu-backdrop" type="button" aria-label={t('close')} onClick={()=>{setMobileOpen(false);menuRef.current?.focus();}}/>}
    {!admin&&mobileOpen&&<nav id="account-mobile-menu" className="customer-mobile-menu" aria-label={t('menu')}>{nav(true)}<AccountLanguageSelector/>{data.session.role==='admin'&&<button type="button" onClick={()=>onNavigate('/admin')}><Icon name="shield"/>{t('owner')}</button>}<button type="button" onClick={()=>void onSignOut()}><Icon name="logout"/>{t('logout')}</button></nav>}
    {!admin&&!customerUi&&guide&&<div className="customer-guide-bar">{guide}</div>}
    <main id="account-main" ref={contentRef} tabIndex={-1} className={admin?'admin-content'+(messagesMode?' messages-content':''):'customer-content'}>
      {ownerMessagesEntry&&<div className="owner-personal-messages"><a href={publicHref('/admin?tab=messages',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/admin?tab=messages');}}}><Icon name="mail"/>{messagesShellText(language,'ownerMessages')}</a></div>}
      {customerUi&&<div className={'customer-account-tools'+(tab==='account'?' is-account':'')} role={tab==='account'?'region':undefined} aria-label={tab==='account'?shellText(language,'preferences'):undefined}>
        <div className="customer-account-tool-actions">{tab==='account'&&<><h2>{shellText(language,'preferences')}</h2><AccountLanguageSelector displayLabel/><button className="button secondary" type="button" onClick={()=>void onSignOut()}><Icon name="logout"/>{t('logout')}</button></>}</div>
        {guide&&<div className="customer-guide-slot">{guide}</div>}
      </div>}
      {invoiceSection&&(tab==='invoices'||admin&&tab==='cash')?invoiceSection.content:admin?<Suspense fallback={<p role="status">{t('loading')}</p>}><AdminDashboard data={data} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/></Suspense>:<CustomerDashboard data={personalDashboardData(data)} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/>}
    </main>
    {!admin&&<nav className={'customer-bottom-nav'+(invoiceSection?' has-invoices':'')} aria-label={t('space')}>{nav()}</nav>}
  </div></>;
}
