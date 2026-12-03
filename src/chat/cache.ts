import {validChatConversation,validChatMessage} from './client';
import type {ChatConversation,ChatMessage} from './types';
export const CHAT_CACHE_PREFIX='kraken-chat-test-v1:';
export interface ChatCache {uid:string;admin:boolean;createdAt:number;messages:ChatMessage[];conversations:ChatConversation[]}
/** Untrusted local data never grants access or crosses an account/role boundary. */
export function parseChatCache(raw:string|null,uid:string,admin:boolean,now=Date.now()):ChatCache|null{
  try{
    if(!raw||raw.length>600000)return null;const value=JSON.parse(raw);
    if(value.uid!==uid||value.admin!==admin||!Number.isFinite(value.createdAt)||value.createdAt>now||now-value.createdAt>43200000||!Array.isArray(value.messages)||value.messages.length>50||!Array.isArray(value.conversations)||value.conversations.length>100||!value.messages.every(validChatMessage)||!value.conversations.every(validChatConversation))return null;
    if(!admin&&(!value.messages.every((row:ChatMessage)=>row.ownerUid===uid&&row.conversationId===uid)||!value.conversations.every((row:ChatConversation)=>row.ownerUid===uid&&row.id===uid)))return null;
    return value;
  }catch{return null;}
}
