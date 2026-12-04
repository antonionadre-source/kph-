import type {ChatMessage} from './types';
import {chatLocale} from './copy';
export const CHAT_DISPLAY_TIME_ZONE='Europe/Zurich';
const ms=(value:string)=>Date.parse(value);
const dayKey=(value:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:CHAT_DISPLAY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(value);
const dayOrdinal=(value:Date)=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:CHAT_DISPLAY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value).map(p=>[p.type,p.value]));return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day))/86400000;};
const localYear=(value:Date)=>new Date(dayOrdinal(value)*86400000).getUTCFullYear();
const locale=(value:unknown)=>chatLocale(value)==='de'?'de-CH':chatLocale(value);
export function messageTime(value:string,language:unknown){return Number.isFinite(ms(value))?new Intl.DateTimeFormat(locale(language),{timeZone:CHAT_DISPLAY_TIME_ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)):'';}
export function messageSeparator(value:string,language:unknown,labels:{today:string;yesterday:string},now=new Date()){
 if(!Number.isFinite(ms(value)))return'';const date=new Date(value),difference=dayOrdinal(now)-dayOrdinal(date),time=messageTime(value,language);
 if(difference===0)return`${labels.today} ${time}`;if(difference===1)return`${labels.yesterday} ${time}`;
 return`${new Intl.DateTimeFormat(locale(language),{timeZone:CHAT_DISPLAY_TIME_ZONE,weekday:'short',day:'numeric',month:'short',...(localYear(date)!==localYear(now)?{year:'numeric'}:{})}).format(date)}, ${time}`;
}
export function messageGroups(messages:ChatMessage[]){return messages.map((message,index)=>{const previous=messages[index-1],next=messages[index+1];const joins=(a:ChatMessage|undefined,b:ChatMessage|undefined)=>Boolean(a&&b&&a.author!=='system'&&a.author===b.author&&a.bookingId===b.bookingId&&dayKey(new Date(a.createdAt))===dayKey(new Date(b.createdAt))&&ms(b.createdAt)>=ms(a.createdAt)&&ms(b.createdAt)-ms(a.createdAt)<300000);return{message,joinPrevious:joins(previous,message),joinNext:joins(message,next),separator:!previous||dayKey(new Date(previous.createdAt))!==dayKey(new Date(message.createdAt))||ms(message.createdAt)-ms(previous.createdAt)>1800000,bookingChanged:Boolean(message.bookingId&&message.bookingId!==previous?.bookingId)};});}
export function emojiOnly(text:string){
 const value=text.trim();if(!value)return false;
 const Segmenter=(Intl as any).Segmenter;
 if(typeof Segmenter!=='function'){
  const token=/(?:[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*[\u{E0020}-\u{E007F}]*)/gu;
  const parts=value.match(token)||[];return parts.length>=1&&parts.length<=3&&value.replace(token,'').trim()==='';
 }
 const parts=[...new Segmenter('de',{granularity:'grapheme'}).segment(value)].map(part=>part.segment).filter(part=>part.trim());
 return parts.length>=1&&parts.length<=3&&parts.every(part=>/^(?:[0-9#*]\uFE0F?\u20E3|(?:\p{Extended_Pictographic}|\p{Regional_Indicator})[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u{E0020}-\u{E007F}]*)$/u.test(part));
}
export function chatInitials(name:string){return name.trim().split(/\s+/).map(part=>part[0]).slice(0,2).join('').toLocaleUpperCase()||'K';}
export function openChatBooking(bookingId:string){window.dispatchEvent(new CustomEvent('kraken-chat-open-booking',{detail:{bookingId}}));}
