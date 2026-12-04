# Chat con Kraken · fase 1 · revisión local TEST

Esta entrega desarrolla únicamente el chat de texto. No activa funciones en
krakenpfm.ch, no modifica DNS, Outlook, Resend, Payrexx, facturación ni datos de
clientes, y no comienza las fases de fotografías o avisos móviles.

## Implementación

- Una conversación por UID, con referencia opcional a un encargo y mensajes Web
  o E-Mail. Historial paginado de 50 mensajes; importación idempotente de los
  mensajes TEST anteriores sin borrar originales ni generar correos nuevos.
- API de servidor con sesión verificada, revocación, correo verificado, origen,
  protección de solicitud, texto plano hasta 2.000 caracteres e idempotencia.
  Ventana móvil transaccional de 20 mensajes por minuto compartida por Web/E-Mail.
- Lectura Firestore en vivo; todas las escrituras, incluidos cursores de lectura
  y preferencias, pasan por el servidor. Solo el propietario o administradores
  pueden leer una conversación. Correo, rutas de respuesta, auditoría y colas
  privadas permanecen inaccesibles al navegador.
- Panel móvil completo, panel de cliente de 400 px en escritorio, entrada desde
  encargos y su detalle, contadores, leído, errores y reintento manual offline.
- Bandeja del dueño con no leídos primero, filtro sin respuesta, datos de cliente,
  encargos y viviendas. Contacto conserva su bandeja independiente. Respuestas
  rápidas y tiempo orientativo configurables; horario común Europe/Zurich.
- Textos del cliente en seis idiomas; dueño en español/alemán. Iconos Lucide,
  foco visible, Escape, controles de 44 px y movimiento reducido.
- Aviso de correo tras diez minutos sin lectura, preferencia de desactivación,
  resumen agrupado al dueño y respuesta firmada incorporada como E-Mail. La cola
  y sus reclamaciones son persistentes; el transporte de esta revisión es un
  buzón TEST en memoria que no puede enviar correos externos.

## Entorno y reproducción

Se utiliza exclusivamente `demo-kraken-chat-phase1`, en el emulador Firestore de
`127.0.0.1:8189`. Los adaptadores rechazan proyectos reales y conexiones externas.
Los usuarios Anna TEST, Bruno TEST y Kraken TEST son identidades sintéticas.
La API verifica tokens contra un adaptador de sesión local; esta demostración
**no acredita un inicio de sesión con Firebase Auth en la nube**. Los listeners
y las reglas sí se ejecutan contra el emulador real de Firestore.

1. Con Firebase CLI y Java compatibles, arrancar:
   `firebase emulators:start --only firestore --project demo-kraken-chat-phase1 --config firebase.chat-test.json`.
2. En otra terminal ejecutar `npm run dev:chat-test`.
3. Abrir `http://127.0.0.1:4339/__kraken_chat_test?identity=chat-client-a&lang=de`
   y, en otro navegador, la misma ruta con `identity=chat-owner&lang=es`.
4. La franja TEST permite cambiar de identidad y consultar el buzón local.
   `POST /__test/advance` con `{"milliseconds":600000}` adelanta el reloj de
   pruebas. `POST /__test/reply` recibe `mailId` y `text` para producir una
   respuesta sintética firmada. Estas rutas existen solo en este servidor local.
5. Ejecutar `npm run test:chat`, `npm run test:chat:emulator` y, con el servidor
   local abierto, `npm run test:chat:browser`. El último necesita Chrome local.

También se ejecutan las regresiones de vistas de cliente, dueño y navegación,
TypeScript y la compilación de frontend. Las evidencias incluyen resultados
JSON y capturas a 375, 390 y 1280 px. El cronómetro local no representa latencia
de Internet ni una garantía para todos los dispositivos físicos.

## Integración pendiente antes de cerrar la fase y publicar

1. Un entorno Firebase/Auth TEST conectado y separado, con dos cuentas reales
   de prueba. Adjuntar el proveedor del chat al área autenticada de ese entorno;
   la web de producción conserva los componentes actuales cuando no hay proveedor.
2. Transporte y recepción Resend TEST aislados, remitente autenticado, secretos
   propios y destinatarios permitidos. Probar la entrega en un buzón externo y la
   respuesta real. Los MX principales de Outlook deben conservarse.
3. Ejecutor programado para la cola y publicación de reglas/índices únicamente
   en TEST. El cron diario actual no sirve para avisos de diez minutos.
4. Antes de una futura activación real, importar el historial de los clientes
   verificados de forma controlada y verificar recuentos. El piloto importa ambos
   clientes sintéticos al arrancar; no ha migrado clientes de producción.
5. Aprobar esta fase después de la prueba conectada. Las fotos y el texto de
   privacidad de su fase, así como PWA, push y búsqueda, siguen para fases posteriores.

Los detalles del puente y los índices están en `chat-email-phase1.md` y
`chat-firestore-indexes.json`. Ninguna captura de esta entrega contiene mensajes
o fotografías de clientes reales.

## Archivos de implementación

- Servidor: `server/chat-service.ts`, `chat-store.ts`, `chat-handler.ts`,
  `chat-email.ts`, `chat-email-store.ts` y `chat-email-content.ts`.
- Cliente: `src/chat/client.ts`, `types.ts`, `copy.ts` y `state.ts`;
  `components/account/chat/ChatProvider.tsx` y `chat.css`.
- Integración de vistas: `CustomerDashboard.tsx`, `AdminDashboard.tsx` y
  `DashboardShell.tsx` de `components/account/`. Sin proveedor TEST conservan
  su comportamiento anterior.
- Reglas, índices y herramientas: `firestore.rules`, `firebase.chat-test.json`,
  `docs/chat-firestore-indexes.json`, `scripts/chat-test-server.ts` y scripts
  de `package.json`.
- Pruebas: `tests/chat-*.test.*` y sus fixtures locales de React.

## Coste

Las pruebas utilizan el emulador local y un buzón en memoria: no generan consumo
de Firebase o Resend en la nube. La estimación previa de US$1–3 mensuales para
datos de chat y fotos era orientativa y excluía Vercel, correo y procesamiento.
Las fotografías aún no forman parte de esta fase. El coste conectado definitivo
se debe revisar con el transporte y el ejecutor de correo elegidos, sin atribuir
al chat la factura que ya tiene el proyecto de producción.
