import type {ChatConversation,ChatMessage} from './types';

/** A read time belongs to its cursor, not to the latest HTTP response. */
function readTime(a:number,aTime:string|undefined,b:number,bTime:string|undefined){
  if(a>b)return aTime;if(b>a)return bTime;
  if(aTime&&bTime)return aTime>bTime?aTime:bTime;
  return aTime||bTime;
}

/** HTTP replies and live snapshots can arrive out of order. Never rewind the inbox. */
export function mergeChatConversations(previous:ChatConversation[],rows:ChatConversation[]){
  const merged=new Map(previous.map(row=>[row.id,row]));
  for(const row of rows){
    const existing=merged.get(row.id);
    if(existing&&row.lastSequence<existing.lastSequence)continue;
    if(existing&&row.lastSequence===existing.lastSequence){
      merged.set(row.id,{...existing,...row,
        updatedAt:existing.updatedAt>row.updatedAt?existing.updatedAt:row.updatedAt,
        customerReadSequence:Math.max(existing.customerReadSequence,row.customerReadSequence),
        adminReadSequence:Math.max(existing.adminReadSequence,row.adminReadSequence),
        customerReadAt:readTime(existing.customerReadSequence,existing.customerReadAt,row.customerReadSequence,row.customerReadAt),
        adminReadAt:readTime(existing.adminReadSequence,existing.adminReadAt,row.adminReadSequence,row.adminReadAt),
        unreadCustomer:Math.min(existing.unreadCustomer,row.unreadCustomer),
        unreadAdmin:Math.min(existing.unreadAdmin,row.unreadAdmin),
      });
    }else merged.set(row.id,row);
  }
  return [...merged.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

/** A bounded listener is an update, not a replacement for already paginated history. */
export function mergeChatMessages(previous:ChatMessage[],rows:ChatMessage[]){
  return [...new Map([...previous,...rows].map(row=>[row.id,row])).values()].sort((a,b)=>a.sequence-b.sequence);
}
