import type {Locale} from '../dashboard/types';
const languages:Locale[]=['de','en','es','pt','it','fr'];
/** Chat payloads use the six server locales, including Swiss German visitors. */
export function chatLocale(language:unknown):Locale{
  const code=typeof language==='string'?language.trim().toLowerCase().split('-')[0]:'';
  return languages.includes(code as Locale)?code as Locale:'de';
}
const copy={
 title:['Chat mit Kraken','Chat with Kraken','Chat con Kraken','Chat com a Kraken','Chat con Kraken','Chat avec Kraken'],
 messages:['Nachrichten','Messages','Mensajes','Mensagens','Messaggi','Messages'],
 close:['Schliessen','Close','Cerrar','Fechar','Chiudere','Fermer'],
 send:['Senden','Send','Enviar','Enviar','Inviare','Envoyer'],
 message:['Ihre Nachricht','Your message','Su mensaje','A sua mensagem','Il suo messaggio','Votre message'],
 caution:['Bitte keine Zugangscodes oder Zahlungsdaten senden.','Please do not send access codes or payment details.','No envíe códigos de acceso ni datos de pago.','Não envie códigos de acesso nem dados de pagamento.','Non invii codici di accesso o dati di pagamento.','N’envoyez pas de codes d’accès ni de données de paiement.'],
 response:['Antwort meist innert {time}','Usually replies within {time}','Respuesta habitual en {time}','Resposta habitual em {time}','Risposta abituale entro {time}','Réponse habituelle sous {time}'],
 afterHours:['Danke für Ihre Nachricht. Wir antworten ab {time} Uhr.','Thank you for your message. We reply from {time}.','Gracias por su mensaje. Respondemos a partir de las {time}.','Obrigado pela sua mensagem. Respondemos a partir das {time}.','Grazie per il suo messaggio. Rispondiamo dalle {time}.','Merci pour votre message. Nous répondons à partir de {time}.'],
 you:['Sie','You','Usted','Cliente','Lei','Vous'],
 system:['Hinweis','Notice','Aviso','Aviso','Avviso','Information'],
 sent:['Gesendet','Sent','Enviado','Enviado','Inviato','Envoyé'],
 read:['Gelesen','Read','Leído','Lido','Letto','Lu'],
 pending:['Wird gesendet…','Sending…','Enviando…','A enviar…','Invio…','Envoi…'],
 unsent:['Nicht gesendet – erneut versuchen','Not sent – retry','No enviado: volver a intentar','Não enviada: tentar novamente','Non inviato: riprovare','Non envoyé : réessayer'],
 offline:['Offline. Gespeicherte Nachrichten sind weiterhin lesbar. Neue Nachrichten werden nicht gesendet.','Offline. Saved messages remain readable. New messages will not be sent.','Sin conexión. Puede leer los mensajes guardados. Los nuevos mensajes no se enviarán.','Sem ligação. Pode ler as mensagens guardadas. As novas mensagens não serão enviadas.','Offline. Può leggere i messaggi salvati. I nuovi messaggi non saranno inviati.','Hors connexion. Les messages enregistrés restent lisibles. Les nouveaux messages ne seront pas envoyés.'],
 retry:['Erneut versuchen','Try again','Volver a intentar','Tentar novamente','Riprovare','Réessayer'],
 loading:['Nachrichten werden geladen…','Loading messages…','Cargando mensajes…','A carregar mensagens…','Caricamento messaggi…','Chargement des messages…'],
 unavailable:['Der Chat ist vorübergehend nicht verfügbar. Ihre Eingabe bleibt erhalten.','Chat is temporarily unavailable. Your draft is kept.','El chat no está disponible ahora. Se conserva su borrador.','O chat está temporariamente indisponível. O seu rascunho foi mantido.','La chat è temporaneamente non disponibile. La bozza viene conservata.','Le chat est temporairement indisponible. Votre brouillon est conservé.'],
 rate:['Zu viele Nachrichten. Bitte versuchen Sie es in einer Minute erneut.','Too many messages. Please try again in one minute.','Demasiados mensajes. Vuelva a intentarlo en un minuto.','Demasiadas mensagens. Tente novamente dentro de um minuto.','Troppi messaggi. Riprovi tra un minuto.','Trop de messages. Réessayez dans une minute.'],
 empty:['Wie können wir Ihnen helfen? Schreiben Sie direkt an das Kraken-Team.','How can we help? Write directly to the Kraken team.','¿En qué podemos ayudarle? Escriba directamente al equipo de Kraken.','Como podemos ajudar? Escreva diretamente à equipa Kraken.','Come possiamo aiutarla? Scriva direttamente al team Kraken.','Comment pouvons-nous vous aider ? Écrivez directement à l’équipe Kraken.'],
 booking:['Auftrag','Booking','Encargo','Serviço','Incarico','Prestation'],
 general:['Allgemeine Nachricht','General message','Mensaje general','Mensagem geral','Messaggio generale','Message général'],
 notifications:['E-Mail bei ungelesenen Nachrichten','Email for unread messages','Correo por mensajes sin leer','Email de mensagens não lidas','Email per messaggi non letti','E-mail pour les messages non lus'],
 notificationHelp:['Nach 10 Minuten ohne Lesen. Diese Einstellung betrifft nur Chat-Hinweise.','After 10 minutes unread. This setting only affects chat notifications.','Tras 10 minutos sin leer. Esta opción solo afecta a los avisos del chat.','Após 10 minutos sem ler. Esta opção afeta apenas os avisos do chat.','Dopo 10 minuti senza lettura. Questa opzione riguarda solo gli avvisi della chat.','Après 10 minutes sans lecture. Ce réglage concerne uniquement les notifications du chat.'],
 saved:['Gespeichert','Saved','Guardado','Guardado','Salvato','Enregistré'],
 earlier:['Ältere Nachrichten laden','Load earlier messages','Cargar mensajes anteriores','Carregar mensagens anteriores','Caricare messaggi precedenti','Charger les messages précédents'],
 all:['Alle','All','Todas','Todas','Tutte','Toutes'],
 unanswered:['Ohne Antwort','Unanswered','Sin respuesta','Sem resposta','Senza risposta','Sans réponse'],
 noConversations:['Keine Gespräche in dieser Ansicht.','No conversations in this view.','No hay conversaciones en esta vista.','Não há conversas nesta vista.','Nessuna conversazione in questa vista.','Aucune conversation dans cette vue.'],
 select:['Wählen Sie ein Gespräch.','Select a conversation.','Seleccione una conversación.','Selecione uma conversa.','Selezioni una conversazione.','Sélectionnez une conversation.'],
 back:['Zur Übersicht','Back to inbox','Volver a la bandeja','Voltar à caixa de entrada','Tornare alla posta','Retour à la liste'],
 customer:['Kunde','Customer','Cliente','Cliente','Cliente','Client'],
 homes:['Wohnungen','Homes','Viviendas','Habitações','Abitazioni','Logements'],
 bookings:['Aufträge','Bookings','Encargos','Serviços','Incarichi','Prestations'],
 quick:['Schnellantworten','Quick replies','Respuestas rápidas','Respostas rápidas','Risposte rapide','Réponses rapides'],
 settings:['Chat-Einstellungen','Chat settings','Ajustes del chat','Definições do chat','Impostazioni chat','Réglages du chat'],
 responseLabel:['Übliche Antwortzeit','Usual response time','Tiempo habitual de respuesta','Tempo habitual de resposta','Tempo abituale di risposta','Délai de réponse habituel'],
 responseHelp:['Leer lassen, um keine Antwortzeit anzuzeigen.','Leave empty to hide the response time.','Déjelo vacío para no mostrar un plazo.','Deixe em branco para não mostrar um prazo.','Lasci vuoto per non mostrare un tempo.','Laissez vide pour masquer le délai.'],
 quickHelp:['Eine Antwort je Zeile. Vor dem Senden können Sie den Text bearbeiten.','One reply per line. You can edit the text before sending.','Una respuesta por línea. Puede editar el texto antes de enviarlo.','Uma resposta por linha. Pode editar o texto antes de enviar.','Una risposta per riga. Può modificarla prima di inviarla.','Une réponse par ligne. Vous pouvez la modifier avant l’envoi.'],
 save:['Speichern','Save','Guardar','Guardar','Salvare','Enregistrer'],
 unread:['ungelesen','unread','sin leer','por ler','non letti','non lus'],
 test:['TEST · keine Kundennachrichten','TEST · no customer messages','TEST · sin mensajes a clientes','TEST · sem mensagens para clientes','TEST · nessun messaggio ai clienti','TEST · aucun message aux clients'],
 trusted:['Auf diesem privaten Gerät offline verfügbar halten','Keep available offline on this private device','Conservar sin conexión en este dispositivo privado','Manter offline neste dispositivo privado','Conservare offline su questo dispositivo privato','Conserver hors connexion sur cet appareil privé'],
 trustedHelp:['Nur auf Ihrem eigenen Gerät aktivieren. Beim Abmelden werden die gespeicherten Chatdaten gelöscht.','Enable only on your own device. Saved chat data is cleared on sign-out.','Actívelo solo en su dispositivo. Los datos guardados se borran al cerrar sesión.','Ative apenas no seu dispositivo. Os dados guardados são apagados ao terminar sessão.','Attivi solo sul suo dispositivo. I dati salvati vengono cancellati alla disconnessione.','Activez uniquement sur votre appareil. Les données enregistrées sont effacées à la déconnexion.'],
 olderFailure:['Ältere Nachrichten konnten nicht geladen werden.','Earlier messages could not be loaded.','No se pudieron cargar los mensajes anteriores.','Não foi possível carregar mensagens anteriores.','Impossibile caricare i messaggi precedenti.','Impossible de charger les messages précédents.'],
 connecting:['Verbindung wird hergestellt…','Connecting…','Conectando…','A ligar…','Connessione…','Connexion…'],
 charLimit:['Maximal 2.000 Zeichen','Maximum 2,000 characters','Máximo 2.000 caracteres','Máximo de 2.000 caracteres','Massimo 2.000 caratteri','Maximum 2 000 caractères'],
 ready:['Bereit zum Antworten','Ready to reply','Listo para responder','Pronto para responder','Pronto a rispondere','Prêt à répondre'],
 newCount:['{count} neue Nachrichten','{count} new messages','{count} mensajes nuevos','{count} mensagens novas','{count} nuovi messaggi','{count} nouveaux messages'],
 discard:['Nicht gesendeten Entwurf entfernen','Remove unsent draft','Eliminar borrador sin enviar','Apagar rascunho não enviado','Eliminare bozza non inviata','Supprimer le brouillon non envoyé'],
} satisfies Record<string,readonly string[]>;
export type ChatCopyKey=keyof typeof copy;
export function chatText(language:string,key:ChatCopyKey,params:Record<string,string|number>={}){
  const index=languages.indexOf(chatLocale(language));let value:string=copy[key][index]||copy[key][0];
  for(const [name,replacement] of Object.entries(params))value=value.replaceAll('{'+name+'}',String(replacement));return value;
}
export const chatCopyLanguages=languages;
export const chatCopyKeys=Object.keys(copy) as ChatCopyKey[];
