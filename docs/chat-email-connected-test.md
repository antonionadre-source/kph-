# Correo de chat conectado · TEST separado

El envío conectado es una capacidad distinta del buzón local. Se conserva el
comportamiento local de fase 1 y no se heredan `RESEND_API_KEY`, el webhook ni
ninguna salida de correo de reservas de producción.

## Condiciones de activación

`createChatConnectedEmailRuntime` exige configuración TEST marcada por
`readChatCloudTestServerConfig`, el mismo proyecto/base de datos TEST y
`KRAKEN_CHAT_TEST_EMAIL_ENABLED=true`. Una URL de producción de Kraken, un
proyecto de producción, claves genéricas o destinatarios ajenos fallan cerrados.

Solo se permiten los dos correos autorizados:

- `antonionadre2@gmail.com` (dueño TEST).
- `antonionadre2+kraken-chat-test@gmail.com` (cliente TEST).

No se normalizan puntos de Gmail, otros alias `+`, `googlemail.com` ni correos de
clientes. El alias conserva su UID y correo verificado en Firebase. Una respuesta
desde el correo principal solo equivale al alias dentro de esta capacidad TEST,
con ruta firmada, UID comprobado y autenticación del remitente válida.

## Configuración privada

Variables exclusivas del servidor, sin prefijo VITE y sin valores en el repositorio:

| Variable | Uso |
| --- | --- |
| `KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY` | Clave de envío del equipo TEST |
| `KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY` | Lectura de recepción del equipo TEST |
| `KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET` | Firma del webhook TEST |
| `KRAKEN_CHAT_TEST_REPLY_SECRET` | Firma de rutas de respuesta; mínimo 32 caracteres |
| `KRAKEN_CHAT_TEST_CRON_SECRET` | Autorización del ejecutor; mínimo 32 caracteres |
| `KRAKEN_CHAT_TEST_EMAIL_FROM` | Remitente explícito: cuenta Kraken o `onboarding@resend.dev` |
| `KRAKEN_CHAT_TEST_REPLY_DOMAIN` | Subdominio asignado `*.resend.app` o subdominio TEST aprobado |
| `KRAKEN_CHAT_TEST_OWNER_EMAIL` | Principal autorizado, si se explicita |
| `KRAKEN_CHAT_TEST_OWNER_LOCALE` | `es` o `de` |
| `KRAKEN_CHAT_TEST_DELIVER_TO_PRIMARY` | `true` solo si el equipo gratuito requiere entregar también el alias al buzón principal |

El último ajuste cambia únicamente el destinatario de entrega TEST. No adopta
encargos, cambia cuentas ni reescribe el correo del cliente. El remitente visible
se identifica como Kraken PFM TEST; asunto y contenido mantienen `[TEST]`.

Es preferible un equipo gratuito de Resend separado para que una clave de lectura
de recepción no pueda acceder a correos reales de producción. El dominio de
recepción asignado por Resend permite probar sin cambiar los MX de Outlook.

## Recepción y exclusiones

El webhook se monta con cuerpo crudo de hasta 32 KB antes del parser JSON y del
middleware de sesión del dashboard. Verifica Svix, carga el mensaje mediante
`GET /emails/receiving/:id?html_format=cid` y exige `authentication.dkim=pass`
del servidor receptor. En este TEST, los dos remitentes Gmail exactos también
deben figurar en la lista explícita de la política; solo entonces se acepta
`authentication.dmarc=pass` o `gray`. Según el
[contrato oficial de recepción](https://resend.com/docs/api-reference/emails/retrieve-received-email),
Resend clasifica como DKIM `gray` las firmas sin alineación con el dominio From;
su DKIM `pass` acredita esa alineación. DMARC `gray` también puede corresponder a
correo autenticado de un dominio sin política DMARC o con `p=none`, como Gmail.
Esta excepción depende de esa clasificación del proveedor y no se extiende a
otros remitentes ni al transporte local. No confía en cabeceras
`Authentication-Results` aportadas por el remitente ni en objetos inyectados o
clonados. DKIM distinto de `pass`, DMARC ausente, desconocido, fallido o con error
de procesamiento, y autenticación ausente se rechazan. La recepción real sigue
pendiente de su comprobación con el proveedor; los fixtures no prueban entrega.

Rutas TEST: `POST /api/kraken-dashboard/chat/email/webhook` y
`GET/POST /api/kraken-dashboard/chat/email/maintenance`. No se registran cuando
falta la activación TEST de correo. Firmas inválidas y peticiones al ejecutor sin
su bearer se rechazan antes de inicializar Firebase o la salida de correo.
La integración en `server.ts` monta después el middleware del chat, seguido del
dashboard existente. Los errores públicos usan códigos estables sin datos privados.

El texto se limita a 2.000 caracteres y pasa por el mismo camino idempotente y
límite de 20 mensajes/minuto del chat. No se importan adjuntos. Los errores
permanentes de mensajes firmados se reconocen con un código, evitando reenvíos
infinitos; las firmas inválidas conservan 401 y fallos temporales 503.

Rebotes, quejas y supresiones se procesan solo con firma válida, remitente y etiqueta
`environment=kraken_chat_test` del envío TEST. Una exclusión se guarda en la base
TEST y bloquea ambos roles, que comparten el mismo buzón. Las listas de reservas
y la supresión de producción permanecen independientes.

## Ejecución y evidencia

La cola comprueba lectura y preferencias al reclamar el aviso después de diez
minutos. Un ejecutor persistente local puede llamar al endpoint de mantenimiento
con su bearer secreto durante la prueba conectada. El cron diario de reservas no
sirve para esta frecuencia y el plan Hobby no se presenta como garantía de diez
minutos. Antes de una publicación futura hará falta un ejecutor adecuado separado.

La API de Resend acepta una clave de idempotencia; las respuestas inciertas no
se reintentan a ciegas. Aceptación de API no equivale a entrega en bandeja: hay que
verificar el mensaje en el buzón TEST y la respuesta real en el chat.
[Idempotencia oficial](https://resend.com/docs/api-reference/emails/send-email).

Pruebas automatizadas: `tests/chat-email-connected.test.ts` y las regresiones
`tests/chat-email.test.ts`. Usan respuestas de red inyectadas y no mandan correos.
`tests/chat-connected-routes.test.ts` comprueba las rutas mediante HTTP real de
Express, incluidos bytes sin modificar, 32 KB, control de acceso e inicialización perezosa.
La prueba real, cuando se ejecute, debe aportar identificadores del proveedor,
horas y recepción comprobada sin publicar claves, secretos ni enlaces firmados.
