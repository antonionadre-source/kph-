import React,{createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {DashboardData,Locale} from '../../../src/dashboard/types';
import type {ChatClient,ChatConversation,ChatMessage,ChatSettings,ChatState} from '../../../src/chat/types';
import {ChatClientError} from '../../../src/chat/client';
import {mergeChatConversations as mergeConversations,mergeChatMessages as mergeMessages} from '../../../src/chat/state';
import {CHAT_CACHE_PREFIX as cachePrefix,parseChatCache} from '../../../src/chat/cache';
import {chatText,chatLocale} from '../../../src/chat/copy';
import {useTranslation} from '../../../i18n';
import {businessHoursLabel,BUSINESS_HOURS,isBusinessOpen} from '../../../src/config/business-hours.mjs';
import {MessageCircle,Send,X,Check,CheckCheck,ChevronLeft,LoaderCircle,WifiOff,RefreshCw,Trash2,Home,Mail} from 'lucide-react';
import './chat.css';

type Pending={id:string;conversationId:string;text:string;bookingId?:string;locale:Locale;status:'sending'|'failed';createdAt:string};
type Context={data:DashboardData;client:ChatClient;admin:boolean;conversations:ChatConversation[];messages:ChatMessage[];selected:string|null;bookingId:string;settings:ChatSettings;preferences:{emailNotifications:boolean};ready:boolean;error:string;online:boolean;opened:boolean;pending:Pending[];hasMore:boolean;trusted:boolean;unread:number;open:(conversationId?:string,bookingId?:string)=>void;close:()=>void;send:(text:string,bookingId?:string)=>Promise<boolean>;retry:(id:string)=>void;discard:(id:string)=>void;read:(sequence:number)=>void;earlier:()=>Promise<void>;refresh:()=>Promise<void>;setBooking:(id:string)=>void;saveSettings:(input:ChatSettings)=>Promise<void>;savePreferences:(enabled:boolean)=>Promise<void>;setTrusted:(value:boolean)=>void};
const ChatContext=createContext<Context|null>(null);
export const useKrakenChat=()=>useContext(ChatContext);
const safeCache=(uid:string,admin:boolean)=>{try{return parseChatCache(localStorage.getItem(cachePrefix+uid),uid,admin);}catch{return null;}};
const clientScopes=new WeakMap<ChatClient,number>();let nextClientScope=0;
type ProviderProps={data:DashboardData;client:ChatClient;admin?:boolean;children:ReactNode};

/** Test-only parent injects a session-bound client. No live provider is enabled by this component. */
export function ChatProvider(props:ProviderProps){
  let scope=clientScopes.get(props.client);if(scope===undefined){scope=++nextClientScope;clientScopes.set(props.client,scope);}
  const admin=props.admin??props.data.session.role==='admin';
  // The key resets every private state and closure before a different identity can render.
  return <ChatSession key={`${props.data.session.uid}:${admin}:${scope}`} {...props} admin={admin}/>;
}

function ChatSession({data,client,admin,children}:ProviderProps&{key?:string;admin:boolean}){
  const uid=data.session.uid,{language}=useTranslation(),initial=useMemo(()=>safeCache(uid,admin),[uid,admin]);
  const [conversations,setConversations]=useState<ChatConversation[]>(initial?.conversations||[]),[messages,setMessages]=useState<ChatMessage[]>(initial?.messages||[]);
  const [selected,setSelected]=useState<string|null>(admin?null:uid),[messagesFor,setMessagesFor]=useState<string|null>(admin?null:uid),[bookingId,setBooking]=useState(''),[opened,setOpened]=useState(false);
  const [settings,setSettings]=useState<ChatSettings>({responseTime:'',quickReplies:[]}),[preferences,setPreferences]=useState({emailNotifications:true});
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[online,setOnline]=useState(()=>navigator.onLine),[pending,setPending]=useState<Pending[]>([]),[hasMore,setHasMore]=useState(false),[nextBefore,setNextBefore]=useState<number|null>(null),[trusted,setTrusted]=useState(Boolean(initial));
  const mounted=useRef(true),selection=useRef(selected),messagesConversation=useRef(messagesFor),sending=useRef(new Set<string>()),readAttempts=useRef(new Map<string,number>()),requestVersion=useRef(0);
  selection.current=selected;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;requestVersion.current++;try{localStorage.removeItem(cachePrefix+uid);}catch{}};},[uid]);
  useEffect(()=>{try{for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(key?.startsWith(cachePrefix)&&key!==cachePrefix+uid)localStorage.removeItem(key);}}catch{}},[uid]);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  useEffect(()=>{document.body.classList.add('kraken-live-chat-active');return()=>document.body.classList.remove('kraken-live-chat-active');},[]);
  useEffect(()=>{try{if(trusted)localStorage.setItem(cachePrefix+uid,JSON.stringify({uid,admin,createdAt:Date.now(),conversations,messages:messages.slice(-50)}));else localStorage.removeItem(cachePrefix+uid);}catch{}},[uid,admin,trusted,conversations,messages]);
  const accept=useCallback((state:ChatState,conversationId:string|null)=>{
    setConversations(previous=>mergeConversations(previous,state.conversations));setSettings(state.settings);setPreferences(state.preferences);setHasMore(state.hasMore);setNextBefore(state.nextBefore);
    setMessages(previous=>{const same=messagesConversation.current===conversationId;messagesConversation.current=conversationId;return same?mergeMessages(previous,state.messages):state.messages;});setMessagesFor(conversationId);setReady(true);setError('');
  },[]);
  const refresh=useCallback(async()=>{const ticket=++requestVersion.current,target=selection.current;try{const state=await client.load(target||undefined);if(mounted.current&&ticket===requestVersion.current)accept(state,target);}catch(cause){if(mounted.current&&ticket===requestVersion.current){setError(cause instanceof ChatClientError?cause.code:'CHAT_UNAVAILABLE');setReady(true);}throw cause;}},[client,accept]);
  useEffect(()=>{setReady(false);setError('');void refresh().catch(()=>{});return()=>{requestVersion.current++;};},[selected,refresh]);
  useEffect(()=>{
    if(!admin)return;
    return client.subscribe(null,value=>{if(mounted.current&&value.conversations)setConversations(previous=>mergeConversations(previous,value.conversations!));},()=>setError('CHAT_UNAVAILABLE'));
  },[client,admin]);
  useEffect(()=>{
    if(!selected)return;
    return client.subscribe(selected,value=>{
      if(!mounted.current||selection.current!==selected)return;
      if(value.conversations)setConversations(previous=>mergeConversations(previous,value.conversations!));
      if(value.messages){setMessages(previous=>{const same=messagesConversation.current===selected;messagesConversation.current=selected;return same?mergeMessages(previous,value.messages!):value.messages!;});setMessagesFor(selected);setReady(true);setError('');}
    },()=>{if(mounted.current&&selection.current===selected)setError('CHAT_UNAVAILABLE');});
  },[client,selected]);
  const open=(conversationId=uid,booking='')=>{setSelected(conversationId);setBooking(booking);setOpened(true);};
  const dispatch=async(item:Pending)=>{
    if(sending.current.has(item.id))return false;sending.current.add(item.id);
    setPending(previous=>previous.map(row=>row.id===item.id?{...row,status:'sending'}:row));
    try{
      if(!navigator.onLine)throw new ChatClientError('NETWORK_ERROR');
      const result=await client.send({conversationId:item.conversationId,text:item.text,...(item.bookingId?{bookingId:item.bookingId}:{}),locale:chatLocale(item.locale)},item.id);
      if(mounted.current){setPending(previous=>previous.filter(row=>row.id!==item.id));if(selection.current===item.conversationId){setMessages(previous=>{const same=messagesConversation.current===item.conversationId;messagesConversation.current=item.conversationId;return mergeMessages(same?previous:[],[result]);});setMessagesFor(item.conversationId);}setError('');}
      return true;
    }catch(cause){if(mounted.current){setPending(previous=>previous.map(row=>row.id===item.id?{...row,status:'failed'}:row));setError(cause instanceof ChatClientError?cause.code:'CHAT_UNAVAILABLE');}return false;}finally{sending.current.delete(item.id);}
  };
  const send=async(text:string,booking?:string)=>{
    const value=text.trim();if(!selected||!value||value.length>2000)return false;
    const item:Pending={id:crypto.randomUUID(),conversationId:selected,text:value,...(booking?{bookingId:booking}:{}),locale:chatLocale(language),status:'sending',createdAt:new Date().toISOString()};setPending(previous=>[...previous,item]);
    await dispatch(item);return true;
  };
  const read=(sequence:number)=>{
    if(!selected||!online||!Number.isSafeInteger(sequence)||sequence<1||(readAttempts.current.get(selected)||0)>=sequence)return;
    const conversation=conversations.find(row=>row.id===selected),cursor=admin?conversation?.adminReadSequence:conversation?.customerReadSequence;
    if((cursor||0)>=sequence)return;const id=selected;readAttempts.current.set(id,sequence);
    void client.read(id,sequence).then(result=>{if(mounted.current)setConversations(previous=>mergeConversations(previous,[result]));}).catch(()=>readAttempts.current.delete(id));
  };
  const earlier=async()=>{if(!selected||!nextBefore)return;try{const target=selected,state=await client.load(target,nextBefore);if(mounted.current&&selection.current===target){setMessages(previous=>mergeMessages(state.messages,previous));setHasMore(state.hasMore);setNextBefore(state.nextBefore);}}catch{setError('OLDER_MESSAGES_UNAVAILABLE');}};
  const saveSettings=async(input:ChatSettings)=>{const value=await client.settings(input);if(mounted.current)setSettings(value);};
  const savePreferences=async(enabled:boolean)=>{const value=await client.preferences(enabled);if(mounted.current)setPreferences(value);};
  const unread=conversations.reduce((sum,row)=>sum+(admin?row.unreadAdmin:row.ownerUid===uid?row.unreadCustomer:0),0);
  const value:Context={data,client,admin,conversations,messages:messagesFor===selected?messages:[],selected,bookingId,settings,preferences,ready,error,online,opened,pending:pending.filter(row=>row.conversationId===selected),hasMore,trusted,unread,open,close:()=>setOpened(false),send,retry:id=>{const item=pending.find(row=>row.id===id);if(item)void dispatch(item);},discard:id=>setPending(previous=>previous.filter(row=>row.id!==id||row.status==='sending')),read,earlier,refresh,setBooking,saveSettings,savePreferences,setTrusted};
  return <ChatContext.Provider value={value}>{children}{!admin&&<CustomerChat/>}</ChatContext.Provider>;
}

export function ChatUnreadBadge(){const chat=useKrakenChat(),{language}=useTranslation();return chat&&chat.unread>0?<span className="kr-chat-badge" aria-label={chatText(language,'newCount',{count:chat.unread})}>{chat.unread>99?'99+':chat.unread}</span>:null;}
export function ChatEntry({bookingId,conversationId,onOpen}:{bookingId?:string;conversationId?:string;onOpen?:()=>void}){const chat=useKrakenChat(),{language}=useTranslation();if(!chat)return null;return <button type="button" className="button secondary kr-chat-entry" onClick={()=>{chat.open(conversationId,bookingId);onOpen?.();}}><MessageCircle size={18}/>{chatText(language,'messages')}<ChatUnreadBadge/></button>;}

function CustomerChat(){
  const chat=useKrakenChat()!,{language}=useTranslation(),launcher=useRef<HTMLButtonElement>(null);
  return <><button ref={launcher} type="button" className="kr-chat-launcher" aria-haspopup="dialog" aria-controls="kraken-customer-chat" aria-label={chatText(language,'title')} onClick={()=>chat.open()}><MessageCircle size={25}/><span>{chatText(language,'title')}</span><ChatUnreadBadge/></button>{chat.opened&&<ChatDialog id="kraken-customer-chat" onClose={chat.close} restoreFocus={()=>launcher.current?.focus()}><ChatThread onClose={chat.close}/></ChatDialog>}</>;
}

function ChatDialog({id,onClose,restoreFocus,children}:{id:string;onClose:()=>void;restoreFocus?:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null),closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{const element=dialog.current;if(!element)return;const previous=document.activeElement as HTMLElement|null;if(!element.open)element.showModal();return()=>{element.close();if(restoreFocus)restoreFocus();else previous?.focus();};},[]);
  return <dialog ref={dialog} id={id} className="kr-chat-dialog" aria-labelledby="kr-chat-title" onCancel={event=>{event.preventDefault();closeRef.current();}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current();}}}>{children}</dialog>;
}

export function ChatThread({onClose,embedded=false}:{onClose?:()=>void;embedded?:boolean}){
  const chat=useKrakenChat()!,{language:activeLanguage}=useTranslation(),language=chat.admin?(chatLocale(activeLanguage)==='de'?'de':'es'):chatLocale(activeLanguage),t=(key:Parameters<typeof chatText>[1],values?:Record<string,string|number>)=>chatText(language,key,values);
  const [text,setText]=useState(''),[loadingEarlier,setLoadingEarlier]=useState(false),[clock,setClock]=useState(()=>new Date());
  const list=useRef<HTMLDivElement>(null),end=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),previousConversation=useRef(chat.selected),lastCount=useRef(0),nearBottom=useRef(true);
  const conversation=chat.conversations.find(row=>row.id===chat.selected),cursor=chat.admin?conversation?.customerReadSequence:conversation?.adminReadSequence;
  const bookings=chat.data.bookings.filter(row=>row.customerId===chat.selected),latestRead=[...chat.messages].reverse().find(row=>row.author===(chat.admin?'admin':'customer')&&row.sequence<=(cursor||0));
  const lastSequence=chat.messages.at(-1)?.sequence||0;
  const dateLabel=(value:string)=>new Intl.DateTimeFormat(language,{timeZone:BUSINESS_HOURS.timeZone,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  const markVisible=()=>{const box=list.current,target=end.current;if(!box||!target||document.visibilityState!=='visible'||!document.hasFocus())return;const bounds=box.getBoundingClientRect(),tail=target.getBoundingClientRect();nearBottom.current=tail.bottom<=bounds.bottom+30;if(nearBottom.current&&bounds.width>0&&bounds.height>0&&tail.top>=Math.max(bounds.top,0)&&tail.bottom<=Math.min(bounds.bottom,window.innerHeight)&&bounds.right>0&&bounds.left<window.innerWidth)chat.read(lastSequence);};
  useEffect(()=>{const timer=setInterval(()=>setClock(new Date()),60000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{if(previousConversation.current!==chat.selected){setText('');previousConversation.current=chat.selected;nearBottom.current=true;lastCount.current=0;}},[chat.selected]);
  useEffect(()=>{
    const first=lastCount.current===0,follow=nearBottom.current||first;lastCount.current=chat.messages.length;
    // The parent opens a native dialog in its effect. Measure after it is visible.
    const frame=requestAnimationFrame(()=>{
      if(follow){const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;list.current?.scrollTo({top:list.current.scrollHeight,behavior:reduced||first?'instant':'smooth'});}
      markVisible();
    });return()=>cancelAnimationFrame(frame);
  },[chat.messages.length,lastSequence,chat.pending.length,chat.selected]);
  useEffect(()=>{const check=()=>markVisible();document.addEventListener('visibilitychange',check);window.addEventListener('focus',check);return()=>{document.removeEventListener('visibilitychange',check);window.removeEventListener('focus',check);};},[lastSequence,chat.selected,chat.online]);
  const afterHours=!isBusinessOpen(clock),errorText=['TOO_MANY_REQUESTS','CHAT_RATE_LIMIT'].includes(chat.error)?t('rate'):chat.error==='OLDER_MESSAGES_UNAVAILABLE'?t('olderFailure'):t('unavailable');
  async function send(event:React.FormEvent){event.preventDefault();const draft=text;if(!draft.trim()||draft.trim().length>2000)return;setText('');if(!await chat.send(draft,chat.bookingId||undefined))setText(draft);input.current?.focus();}
  return <section className={'kr-chat-thread'+(embedded?' is-embedded':'')}>
    <header className="kr-chat-header"><span className="kr-chat-brand"><MessageCircle size={23}/></span><div><h2 id="kr-chat-title">{chat.admin?conversation?.name||t('title'):t('title')}</h2><p>{chat.settings.responseTime&&<>{t('response',{time:chat.settings.responseTime})} · </>}{businessHoursLabel(language)}</p></div>{onClose&&<button type="button" className="kr-chat-icon" aria-label={t(chat.admin?'back':'close')} onClick={onClose}>{chat.admin?<ChevronLeft/>:<X/>}</button>}</header>
    <p className="kr-chat-test">{t('test')}</p>
    {!chat.online&&<p className="kr-chat-notice" role="status"><WifiOff size={18}/>{t('offline')}</p>}
    {chat.error&&chat.online&&<div className="kr-chat-error" role="alert"><span>{errorText}</span><button type="button" onClick={()=>void chat.refresh().catch(()=>{})}>{t('retry')}</button></div>}
    <div className="kr-chat-log" ref={list} onScroll={markVisible} role="log" aria-label={t('messages')} aria-live="polite" aria-relevant="additions text">
      {chat.hasMore&&<button type="button" className="kr-chat-earlier" disabled={loadingEarlier} onClick={()=>{setLoadingEarlier(true);void chat.earlier().finally(()=>setLoadingEarlier(false));}}>{loadingEarlier?<LoaderCircle className="kr-chat-spin" size={17}/>:null}{t('earlier')}</button>}
      {!chat.ready?<p role="status">{t('loading')}</p>:!chat.messages.length&&!chat.pending.length?<div className="kr-chat-empty"><MessageCircle size={36}/><p>{t('empty')}</p></div>:null}
      {chat.messages.map(message=>{const own=message.author===(chat.admin?'admin':'customer'),booking=chat.data.bookings.find(row=>row.id===message.bookingId);return <article className={'kr-chat-message '+(own?'own':message.author==='system'?'system':'incoming')} key={message.id} data-message-id={message.id}><header><strong>{message.author==='system'?t('system'):message.author==='admin'?'Kraken':chat.admin?conversation?.name||t('customer'):t('you')}</strong><time dateTime={message.createdAt}>{dateLabel(message.createdAt)}</time></header>{message.bookingId&&<small className="kr-chat-reference">{t('booking')} · {booking?.reference||message.bookingId}</small>}<p>{message.text}</p><footer><span>{message.channel}</span>{own&&(latestRead?.id===message.id?<span><CheckCheck size={14}/>{t('read')}</span>:message.sequence>(cursor||0)?<span><Check size={14}/>{t('sent')}</span>:null)}</footer></article>;})}
      {chat.pending.map(item=><article className="kr-chat-message own pending" key={item.id}><p>{item.text}</p><footer>{item.status==='sending'?<span><LoaderCircle className="kr-chat-spin" size={14}/>{t('pending')}</span>:<><button type="button" onClick={()=>chat.retry(item.id)}><RefreshCw size={15}/>{t('unsent')}</button><button type="button" className="kr-chat-icon" aria-label={t('discard')} onClick={()=>chat.discard(item.id)}><Trash2 size={16}/></button></>}</footer></article>)}
      <div ref={end} className="kr-chat-end"/>
    </div>
    {!chat.admin&&afterHours&&<p className="kr-chat-after-hours">{t('afterHours',{time:BUSINESS_HOURS.opens})}</p>}
    {chat.admin&&chat.settings.quickReplies.length>0&&<div className="kr-chat-quick" aria-label={t('quick')}>{chat.settings.quickReplies.map((reply,index)=><button key={index} type="button" onClick={()=>{setText(reply);input.current?.focus();}}>{reply}</button>)}</div>}
    <form className="kr-chat-composer" onSubmit={event=>void send(event)}>
      <label className="kr-chat-booking"><span>{t('booking')}</span><select value={chat.bookingId} onChange={event=>chat.setBooking(event.target.value)}><option value="">{t('general')}</option>{bookings.map(booking=><option value={booking.id} key={booking.id}>{booking.reference}</option>)}</select></label>
      <label htmlFor="kr-chat-input">{t('message')}</label><div className="kr-chat-compose-row"><textarea ref={input} id="kr-chat-input" rows={2} maxLength={2000} value={text} onChange={event=>setText(event.target.value)} aria-describedby="kr-chat-caution"/><button className="kr-chat-send" type="submit" aria-label={t('send')} disabled={!chat.ready||!text.trim()||chat.pending.some(row=>row.status==='sending')}><Send size={21}/></button></div>
      <p id="kr-chat-caution" className="kr-chat-caution">{t('caution')} <span>{text.length}/2000</span></p>
    </form>
  </section>;
}

export function ChatPreferences(){
  const chat=useKrakenChat(),{language}=useTranslation(),[busy,setBusy]=useState(false),[error,setError]=useState('');if(!chat||chat.admin)return null;
  return <section className="card kr-chat-preferences"><h2><MessageCircle size={22}/>{chatText(language,'title')}</h2><label><input type="checkbox" checked={chat.preferences.emailNotifications} disabled={busy||!chat.ready} onChange={event=>{setBusy(true);setError('');void chat.savePreferences(event.target.checked).catch(()=>setError(chatText(language,'unavailable'))).finally(()=>setBusy(false));}}/>{chatText(language,'notifications')}</label><p>{chatText(language,'notificationHelp')}</p><label><input type="checkbox" checked={chat.trusted} onChange={event=>chat.setTrusted(event.target.checked)}/>{chatText(language,'trusted')}</label><p>{chatText(language,'trustedHelp')}</p>{error&&<p role="alert">{error}</p>}</section>;
}

export function ChatSettings(){
  const chat=useKrakenChat(),{language}=useTranslation(),locale=chatLocale(language)==='de'?'de':'es',[response,setResponse]=useState(''),[quick,setQuick]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
  useEffect(()=>{if(chat){setResponse(chat.settings.responseTime);setQuick(chat.settings.quickReplies.join('\n'));}},[chat?.settings]);if(!chat||!chat.admin)return null;
  return <form className="card kr-chat-settings" onSubmit={event=>{event.preventDefault();if(busy)return;setBusy(true);setStatus('');void chat.saveSettings({responseTime:response.trim(),quickReplies:quick.split('\n').map(row=>row.trim()).filter(Boolean)}).then(()=>setStatus(chatText(locale,'saved'))).catch(()=>setStatus(chatText(locale,'unavailable'))).finally(()=>setBusy(false));}}><h2><MessageCircle/>{chatText(locale,'settings')}</h2><label>{chatText(locale,'responseLabel')}<input maxLength={80} value={response} onChange={event=>setResponse(event.target.value)}/></label><p>{chatText(locale,'responseHelp')}</p><label>{chatText(locale,'quick')}<textarea rows={5} maxLength={4000} value={quick} onChange={event=>setQuick(event.target.value)}/></label><p>{chatText(locale,'quickHelp')}</p><button className="button" disabled={busy||!chat.ready}>{busy?<LoaderCircle className="kr-chat-spin" size={18}/>:null}{chatText(locale,'save')}</button>{status&&<p role="status">{status}</p>}</form>;
}

export function AdminChatInbox(){
  const chat=useKrakenChat(),{language}=useTranslation(),locale=chatLocale(language)==='de'?'de':'es',t=(key:Parameters<typeof chatText>[1])=>chatText(locale,key),[filter,setFilter]=useState<'all'|'unanswered'>('all'),[mobile,setMobile]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width:760px)').matches);
  useEffect(()=>{const media=window.matchMedia('(max-width:760px)'),change=()=>setMobile(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);if(!chat||!chat.admin)return null;
  const rows=[...chat.conversations].filter(row=>filter==='all'||row.needsReply).sort((a,b)=>Number(b.unreadAdmin>0)-Number(a.unreadAdmin>0)||b.updatedAt.localeCompare(a.updatedAt));
  const customer=chat.data.customers.find(row=>row.id===chat.selected),homes=chat.data.properties.filter(row=>row.ownerId===chat.selected),bookings=chat.data.bookings.filter(row=>row.customerId===chat.selected);
  return <section className={'kr-chat-inbox'+(chat.selected&&chat.opened?' has-selection':'')} aria-label={t('messages')}><div className="kr-chat-inbox-list"><header><h2>{t('messages')} <ChatUnreadBadge/></h2><div className="kr-chat-filters" role="group" aria-label={t('messages')}>{(['all','unanswered'] as const).map(value=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{t(value)}</button>)}</div></header>{!chat.ready?<p role="status">{t('loading')}</p>:!rows.length?<p className="kr-chat-empty">{t('noConversations')}</p>:rows.map(row=><button type="button" key={row.id} className={'kr-chat-inbox-row'+(row.id===chat.selected?' active':'')} onClick={()=>chat.open(row.id)}><span className="kr-chat-avatar">{row.name.slice(0,1).toUpperCase()||'K'}</span><span><strong>{row.name}</strong><small>{row.lastText||t('ready')}</small><time dateTime={row.updatedAt}>{new Intl.DateTimeFormat(locale,{timeZone:BUSINESS_HOURS.timeZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(row.updatedAt))}</time></span>{row.unreadAdmin>0&&<span className="kr-chat-badge">{row.unreadAdmin}</span>}</button>)}</div>
    <div className="kr-chat-inbox-detail">{chat.selected&&chat.opened&&!mobile?<><ChatThread embedded onClose={chat.close}/><aside className="kr-chat-customer-rail"><h3>{t('customer')}</h3><strong>{customer?.name||chat.conversations.find(row=>row.id===chat.selected)?.name}</strong>{customer?.email&&<a href={'mailto:'+encodeURIComponent(customer.email)}><Mail size={16}/>{customer.email}</a>}{customer?.phone&&<p>{customer.phone}</p>}<h3>{t('bookings')}</h3>{bookings.map(booking=><button type="button" key={booking.id} className={chat.bookingId===booking.id?'active':''} onClick={()=>chat.setBooking(booking.id)}>{booking.reference}</button>)}<h3>{t('homes')}</h3>{homes.map(home=><div key={home.id}><Home size={17}/><strong>{home.name}</strong><p>{home.street} {home.number}<br/>{home.postalCode} {home.city}</p></div>)}</aside></>:<div className="kr-chat-empty"><MessageCircle size={40}/><p>{t('select')}</p></div>}</div>{mobile&&chat.selected&&chat.opened&&<ChatDialog id="kraken-owner-chat" onClose={chat.close}><ChatThread onClose={chat.close}/></ChatDialog>}</section>;
}
