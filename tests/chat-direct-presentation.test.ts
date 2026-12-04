import test from 'node:test';
import assert from 'node:assert/strict';
import {emojiOnly,messageGroups,messageSeparator,messageTime} from '../src/chat/presentation.ts';
import {directChatText,directQuickReplies,type DirectChatKey} from '../src/chat/direct-copy.ts';
import type {ChatMessage} from '../src/chat/types.ts';

const message=(sequence:number,createdAt:string,change:Partial<ChatMessage>={}):ChatMessage=>({
 id:`m_${sequence}`,conversationId:'test-customer',ownerUid:'test-customer',author:'customer',text:'Synthetic TEST message',bookingId:null,
 createdAt,sequence,channel:'Web',locale:'de',isTest:true,...change,
});
const labels={today:'TODAY_TEST',yesterday:'YESTERDAY_TEST'};

test('emoji rendering remains safe when a browser has no Intl.Segmenter',()=>{
 const descriptor=Object.getOwnPropertyDescriptor(Intl,'Segmenter');
 try{
  Object.defineProperty(Intl,'Segmenter',{value:undefined,configurable:true,writable:true});
  assert.equal(emojiOnly('👌✨'),true);assert.equal(emojiOnly('👨‍👩‍👧‍👦'),true);assert.equal(emojiOnly('🇨🇭'),true);
  assert.equal(emojiOnly('1️⃣'),true);assert.equal(emojiOnly('123'),false);assert.equal(emojiOnly('👌✨🙂👍'),false);assert.equal(emojiOnly('hola 🙂'),false);
 }finally{if(descriptor)Object.defineProperty(Intl,'Segmenter',descriptor);else delete(Intl as any).Segmenter;}
});

test('message groups join only the same author and booking within five minutes on the same Zurich day',()=>{
 const first=message(1,'2026-12-04T09:00:00.000Z');
 const within=message(2,'2026-12-04T09:04:59.999Z');
 assert.equal(messageGroups([first,within])[0].joinNext,true);
 assert.equal(messageGroups([first,within])[1].joinPrevious,true);
 for(const second of[
  message(2,'2026-12-04T09:05:00.000Z'),
  message(2,'2026-12-04T09:01:00.000Z',{author:'admin'}),
  message(2,'2026-12-04T09:01:00.000Z',{bookingId:'test-booking'}),
  message(2,'2026-12-04T08:59:59.000Z'),
 ])assert.equal(messageGroups([first,second])[1].joinPrevious,false);
 const midnight=messageGroups([message(1,'2026-12-03T22:59:59.000Z'),message(2,'2026-12-03T23:00:00.000Z')]);
 assert.equal(midnight[1].joinPrevious,false);assert.equal(midnight[1].separator,true);
 const system=messageGroups([first,message(2,'2026-12-04T09:01:00.000Z',{author:'system'}),message(3,'2026-12-04T09:02:00.000Z')]);
 assert.equal(system[0].joinNext,false);assert.equal(system[1].joinPrevious,false);assert.equal(system[1].joinNext,false);assert.equal(system[2].joinPrevious,false);
});

test('time separators use the more-than-thirty-minute boundary and booking dividers follow an actual reference change',()=>{
 const first=message(1,'2026-12-04T09:00:00.000Z',{bookingId:'booking-a'});
 const exact=messageGroups([first,message(2,'2026-12-04T09:30:00.000Z',{bookingId:'booking-a'})]);
 assert.equal(exact[0].separator,true);assert.equal(exact[0].bookingChanged,true);
 assert.equal(exact[1].separator,false);assert.equal(exact[1].bookingChanged,false);
 assert.equal(messageGroups([first,message(2,'2026-12-04T09:30:00.001Z')])[1].separator,true);
 assert.equal(messageGroups([first,message(2,'2026-12-04T09:01:00.000Z',{bookingId:'booking-b'})])[1].bookingChanged,true);
 assert.equal(messageGroups([first,message(2,'2026-12-04T09:01:00.000Z')])[1].bookingChanged,false);
});

test('emoji-only messages count one to three graphemes, including flags, families and keycaps, but never ordinary numbers',()=>{
 for(const text of['👌','👌✨','😀 👍🏽 ✨','🇨🇭','👨‍👩‍👧‍👦','1️⃣',' 🇨🇭 👨‍👩‍👧‍👦 👍🏽 '])assert.equal(emojiOnly(text),true,text);
 for(const text of['','  ','1','123','#','*','CH',':)','Thanks 👍','😀😃😄😁','🇨🇭 🇵🇹 🇫🇷 🇮🇹'])assert.equal(emojiOnly(text),false,text);
});

test('today and yesterday follow Zurich calendar days, including both DST changes',()=>{
 assert.equal(messageSeparator('2026-12-03T23:10:00Z','de',labels,new Date('2026-12-04T00:15:00Z')),'TODAY_TEST 00:10');
 assert.equal(messageSeparator('2026-12-03T22:40:00Z','es',labels,new Date('2026-12-03T23:10:00Z')),'YESTERDAY_TEST 23:40');
 // The spring day is 23 hours; the autumn day is 25 hours.
 assert.equal(messageSeparator('2026-03-28T23:30:00Z','de',labels,new Date('2026-03-29T22:30:00Z')),'YESTERDAY_TEST 00:30');
 assert.equal(messageSeparator('2026-10-24T22:30:00Z','de',labels,new Date('2026-10-25T23:30:00Z')),'YESTERDAY_TEST 00:30');
 assert.equal(messageTime('2026-03-29T00:30:00Z','de'),'01:30');assert.equal(messageTime('2026-03-29T01:30:00Z','de'),'03:30');
 assert.equal(messageTime('invalid','fr'),'');assert.equal(messageSeparator('invalid','de',labels),'');
});

test('older date separators disambiguate a previous Zurich year even while UTC is still December',()=>{
 const now=new Date('2026-12-31T23:30:00Z'); // 1 January 2027, 00:30 in Zurich.
 assert.match(messageSeparator('2026-01-01T12:00:00Z','de',labels,now),/2026/);
});

test('all client presentation states have six nonempty translations and resolve their runtime values',()=>{
 const keys:DirectChatKey[]=['placeholder','seen','today','yesterday','now','mail','reply','copy','copied','copyFailed','replyTo','cancelReply','info','newMessages','general','clearBooking','emptyTitle','empty','changeDate','sendPhotos','askPrice','photoPending','addPhotos','camera','gallery','photoActions','quickTitle','quickPhotos','quickPayment','quickArrival','quickThanks','quickCustom','emptyPhotos','sharedPhotos','openBooking','photo','nextPhoto','previousPhoto','download','saveHome','photoUnavailable','photoCancel'];
 for(const language of['de','en','es','pt','it','fr'])for(const key of keys){
  const value=directChatText(language,key,{name:'TEST_NAME',count:3,hours:'TEST_HOURS',reference:'TEST_REFERENCE'});
  assert.ok(value.trim(),`${language}:${key}`);assert.doesNotMatch(value,/\{(?:name|count|hours|reference)\}/,`${language}:${key}`);
 }
 for(const key of keys)assert.equal(directChatText('unknown',key),directChatText('de',key));
 assert.equal(directChatText('de-CH','placeholder'),'Nachricht…');
 assert.equal(directChatText('pt-PT','placeholder'),'Mensagem…');
 assert.match(directChatText('de','empty',{hours:'TEST_HOURS'}),/Sie/);
 assert.match(directChatText('fr','empty',{hours:'TEST_HOURS'}),/Écrivez-nous/);
});

test('only recognized built-in replies translate into the customer language; custom owner text and template order remain intact',()=>{
 const defaults=['Bitte senden Sie uns Fotos der Wohnung.','Bitte prüfen Sie Ihre Zahlungsinformationen im Kundenbereich.','Wir kommen um …','Vielen Dank für Ihren Auftrag.'];
 const photoTranslations=new Set<string>();
 for(const language of['de','en','es','pt','it','fr']){
  const replies=directQuickReplies(defaults,language,'es');
  assert.equal(replies.length,4);assert.equal(replies[0].title,'Pedir fotos');assert.equal(replies[1].title,'Recordar pago');assert.equal(replies[2].title,'Hora de llegada');assert.equal(replies[3].title,'Gracias');
  assert.ok(replies.every(reply=>reply.locale===language&&reply.text.trim()));photoTranslations.add(replies[0].text);
 }
 assert.equal(photoTranslations.size,6);
 const custom='Guten Tag, wir kommen morgen um 10:00. {leave-literal}';
 const replies=directQuickReplies([defaults[3],custom,defaults[0]],'fr','de');
 assert.equal(replies[0].title,'Danke');assert.equal(replies[0].text,'Merci d’avoir choisi Kraken.');
 assert.equal(replies[1].title,'Antwort 2');assert.equal(replies[1].text,custom);
 assert.equal(replies[2].title,'Fotos anfragen');assert.equal(replies[2].text,'Envoyez-nous quelques photos du logement.');
 assert.equal(directQuickReplies([defaults[0]+' '],'en','es')[0].text,defaults[0]+' ');
 assert.equal(directQuickReplies([defaults[0]],'unknown','es')[0].text,defaults[0]);
});
