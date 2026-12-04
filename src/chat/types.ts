import type {Locale} from '../dashboard/types';
export interface ChatReply {id:string;text:string;author:'admin'|'customer'|'system';channel:'Web'|'E-Mail'}
export interface ChatMessage {
  id:string; conversationId:string; ownerUid:string; author:'admin'|'customer'|'system';
  text:string; bookingId:string|null; createdAt:string; sequence:number; channel:'Web'|'E-Mail'; locale:Locale;
  isTest:true;replyTo?:ChatReply;
}
export interface ChatConversation {
  id:string; ownerUid:string; name:string; locale:Locale; lastText:string; updatedAt:string;
  lastSequence:number; customerReadSequence:number; adminReadSequence:number;
  unreadCustomer:number; unreadAdmin:number; needsReply:boolean; isTest:true;
  lastAuthor?:'admin'|'customer'|'system';adminReadAt?:string;customerReadAt?:string;
}
export interface ChatSettings {responseTime:string;quickReplies:string[]}
export interface ChatState {
  conversations:ChatConversation[];messages:ChatMessage[];settings:ChatSettings;
  preferences:{emailNotifications:boolean};hasMore:boolean;nextBefore:number|null;
}
export type ChatIdentity={uid:string;getIdToken:()=>Promise<string>};
export interface ChatClient {
  load(conversationId?:string,before?:number):Promise<ChatState>;
  send(input:{conversationId:string;text:string;bookingId?:string;locale:Locale;replyToMessageId?:string},key:string):Promise<ChatMessage>;
  read(conversationId:string,sequence:number):Promise<ChatConversation>;
  preferences(emailNotifications:boolean):Promise<{emailNotifications:boolean}>;
  settings(input:ChatSettings):Promise<ChatSettings>;
  subscribe(conversationId:string|null,onChange:(value:{conversations?:ChatConversation[];messages?:ChatMessage[]})=>void,onError:(error:unknown)=>void):()=>void;
}
