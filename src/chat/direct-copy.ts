import {chatLocale} from './copy';
const languages=['de','en','es','pt','it','fr'];
const copy={
 placeholder:['Nachricht…','Message…','Mensaje…','Mensagem…','Messaggio…','Message…'],
 seen:['Gesehen','Seen','Visto','Visto','Visto','Vu'],
 today:['Heute','Today','Hoy','Hoje','Oggi','Aujourd’hui'],
 yesterday:['Gestern','Yesterday','Ayer','Ontem','Ieri','Hier'],
 now:['Jetzt','Now','Ahora','Agora','Ora','Maintenant'],
 mail:['per E-Mail','by email','por correo','por e-mail','via e-mail','par e-mail'],
 reply:['Antworten','Reply','Responder','Responder','Rispondi','Répondre'],
 copy:['Kopieren','Copy','Copiar','Copiar','Copia','Copier'],
 copied:['Nachricht kopiert','Message copied','Mensaje copiado','Mensagem copiada','Messaggio copiato','Message copié'],
 copyFailed:['Bitte wählen Sie den Text zum Kopieren aus.','Please select the text to copy it.','Seleccione el texto para copiarlo.','Selecione o texto para o copiar.','Selezioni il testo da copiare.','Sélectionnez le texte à copier.'],
 replyTo:['Antwort auf {name}','Replying to {name}','Respondiendo a {name}','A responder a {name}','In risposta a {name}','En réponse à {name}'],
 cancelReply:['Antwort verwerfen','Cancel reply','Cancelar respuesta','Cancelar resposta','Annulla risposta','Annuler la réponse'],
 info:['Kundeninformationen','Customer information','Información del cliente','Informações do cliente','Informazioni sul cliente','Informations client'],
 newMessages:['Neue Nachrichten','New messages','Nuevos mensajes','Novas mensagens','Nuovi messaggi','Nouveaux messages'],
 general:['Allgemein','General','General','Geral','Generale','Général'],
 clearBooking:['Auftragsbezug entfernen','Remove booking reference','Quitar referencia de encargo','Remover referência do serviço','Rimuovi riferimento al servizio','Retirer la référence de prestation'],
 emptyTitle:['Ihr Zuhause. In guten Händen.','Your home. In good hands.','Su hogar. En buenas manos.','A sua casa. Em boas mãos.','La sua casa. In buone mani.','Votre foyer. Entre de bonnes mains.'],
 empty:['Schreiben Sie uns – wir antworten {hours}.','Write to us. We reply {hours}.','Escríbanos. Respondemos {hours}.','Escreva-nos. Respondemos {hours}.','Ci scriva. Rispondiamo {hours}.','Écrivez-nous. Nous répondons {hours}.'],
 changeDate:['Termin ändern','Change an appointment','Cambiar una cita','Alterar uma marcação','Cambiare un appuntamento','Modifier un rendez-vous'],
 sendPhotos:['Fotos senden','Send photos','Enviar fotos','Enviar fotografias','Inviare foto','Envoyer des photos'],
 askPrice:['Frage zum Preis','Ask about pricing','Consultar el precio','Perguntar pelo preço','Domanda sul prezzo','Question sur le prix'],
 photoPending:['Fotos sind in diesem TEST-Chat noch nicht aktiviert. Sie können uns Ihr Anliegen als Nachricht senden.','Photos are not yet enabled in this TEST chat. You can describe what you need in a message.','Las fotos aún no están activadas en este chat TEST. Puede describir lo que necesita en un mensaje.','As fotografias ainda não estão ativas neste chat TEST. Pode descrever o que precisa numa mensagem.','Le foto non sono ancora attive in questa chat TEST. Può descrivere ciò di cui ha bisogno in un messaggio.','Les photos ne sont pas encore activées dans ce chat TEST. Vous pouvez décrire votre besoin dans un message.'],
 addPhotos:['Fotos hinzufügen','Add photos','Añadir fotos','Adicionar fotografias','Aggiungi foto','Ajouter des photos'],
 camera:['Foto aufnehmen','Take a photo','Hacer una foto','Tirar fotografia','Scattare una foto','Prendre une photo'],
 gallery:['Aus Galerie wählen','Choose from gallery','Elegir de la galería','Escolher da galeria','Scegli dalla galleria','Choisir dans la galerie'],
 photoActions:['Fotooptionen','Photo options','Opciones de fotos','Opções de fotografias','Opzioni foto','Options des photos'],
 quickTitle:['Schnellantworten','Quick replies','Respuestas rápidas','Respostas rápidas','Risposte rapide','Réponses rapides'],
 quickPhotos:['Fotos anfragen','Ask for photos','Pedir fotos','Pedir fotografias','Richiedere foto','Demander des photos'],
 quickPayment:['Zahlung erinnern','Payment reminder','Recordar pago','Lembrar pagamento','Ricordare il pagamento','Rappel de paiement'],
 quickArrival:['Ankunftszeit','Arrival time','Hora de llegada','Hora de chegada','Ora di arrivo','Heure d’arrivée'],
 quickThanks:['Danke','Thank you','Gracias','Obrigado','Grazie','Merci'],
 quickCustom:['Antwort {count}','Reply {count}','Respuesta {count}','Resposta {count}','Risposta {count}','Réponse {count}'],
 emptyPhotos:['Noch keine geteilten Fotos','No shared photos yet','Todavía no hay fotos compartidas','Ainda não existem fotografias partilhadas','Nessuna foto condivisa','Aucune photo partagée'],
 sharedPhotos:['Geteilte Fotos','Shared photos','Fotos compartidas','Fotografias partilhadas','Foto condivise','Photos partagées'],
 openBooking:['Auftrag {reference} öffnen','Open booking {reference}','Abrir encargo {reference}','Abrir serviço {reference}','Apri servizio {reference}','Ouvrir la prestation {reference}'],
 photo:['Foto {count}','Photo {count}','Foto {count}','Fotografia {count}','Foto {count}','Photo {count}'],
 nextPhoto:['Nächstes Foto','Next photo','Siguiente foto','Fotografia seguinte','Foto successiva','Photo suivante'],
 previousPhoto:['Vorheriges Foto','Previous photo','Foto anterior','Fotografia anterior','Foto precedente','Photo précédente'],
 download:['Herunterladen','Download','Descargar','Descarregar','Scarica','Télécharger'],
 saveHome:['In Wohnung speichern','Save to property','Guardar en la vivienda','Guardar no imóvel','Salva nell’abitazione','Enregistrer dans le logement'],
 photoUnavailable:['Foto nicht verfügbar','Photo unavailable','Foto no disponible','Fotografia indisponível','Foto non disponibile','Photo indisponible'],
 photoCancel:['Upload abbrechen','Cancel upload','Cancelar subida','Cancelar envio','Annulla caricamento','Annuler l’envoi'],
} as const;
export type DirectChatKey=keyof typeof copy;
export function directChatText(language:unknown,key:DirectChatKey,values:Record<string,string|number>={}){let text:string=copy[key][languages.indexOf(chatLocale(language))]||copy[key][0];for(const[key,value]of Object.entries(values))text=text.replaceAll('{'+key+'}',String(value));return text;}
const defaultQuick=['Bitte senden Sie uns Fotos der Wohnung.','Bitte prüfen Sie Ihre Zahlungsinformationen im Kundenbereich.','Wir kommen um …','Vielen Dank für Ihren Auftrag.'];
const localizedQuick=[
 ['Bitte senden Sie uns Fotos der Wohnung.','Please send us photos of the property.','Envíenos unas fotos de la vivienda.','Envie-nos fotografias do imóvel.','Ci invii alcune foto dell’abitazione.','Envoyez-nous quelques photos du logement.'],
 ['Bitte prüfen Sie Ihre Zahlungsinformationen im Kundenbereich.','Please check your payment information in your customer account.','Revise la información de pago en su área de cliente.','Consulte os dados de pagamento na sua área de cliente.','Controlli le informazioni di pagamento nella sua area cliente.','Consultez les informations de paiement dans votre espace client.'],
 ['Wir kommen um …','We will arrive at …','Llegaremos a las …','Chegaremos às …','Arriveremo alle …','Nous arriverons à …'],
 ['Vielen Dank für Ihren Auftrag.','Thank you for your booking.','Gracias por confiar en Kraken.','Obrigado por confiar na Kraken.','Grazie per aver scelto Kraken.','Merci d’avoir choisi Kraken.'],
];
/** Translate only recognized built-in templates; never rewrite an owner's custom text. */
export function directQuickReplies(configured:string[],customerLocale:unknown,ownerLocale:unknown){return configured.map((text,index)=>{const builtIn=defaultQuick.indexOf(text),keys=['quickPhotos','quickPayment','quickArrival','quickThanks'] as const;return{title:directChatText(ownerLocale,builtIn<0?'quickCustom':keys[builtIn],{count:index+1}),text:builtIn<0?text:localizedQuick[builtIn][languages.indexOf(chatLocale(customerLocale))],locale:chatLocale(customerLocale)};});}
