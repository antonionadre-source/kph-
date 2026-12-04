import {accountLocale} from './copy';
import type {Booking,DashboardData} from '../../src/dashboard/types';

const copy={
  ownerMessages:['Nachrichten im Inhaberbereich','Owner messages','Mensajes del panel','Mensagens do proprietário','Messaggi del titolare','Messages du propriétaire'],
  contacts:['Kontaktanfragen','Contact enquiries','Consultas de Contacto','Pedidos de contacto','Richieste di contatto','Demandes de contact'],
} as const;
const languages=['de','en','es','pt','it','fr'] as const;
export function messagesShellText(language:string,key:keyof typeof copy){return copy[key][languages.indexOf(accountLocale(language))];}

/** A personal route never turns the authenticated owner into a customer. */
export function personalOwnerMessagesEnabled(adminRoute:boolean,role:string,connectedMessages:boolean){return connectedMessages&&!adminRoute&&role==='admin';}

/** View-only navigation can select only a booking already in the staff snapshot. */
export function adminMessagesBooking(data:Pick<DashboardData,'session'|'bookings'>,bookingId:unknown):Booking|null{
  if(data.session.role!=='admin'||typeof bookingId!=='string')return null;
  return data.bookings.find(booking=>booking.id===bookingId)||null;
}
