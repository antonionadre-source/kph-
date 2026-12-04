# Avisos WhatsApp de Kraken: preparación en TEST

Estado: código preparado y desactivado. No se ha conectado Meta, enviado un aviso ni comprobado una entrega. WhatsApp Business en el teléfono no proporciona por sí solo credenciales de Cloud API. El número privado del destinatario se configura en el servidor; no se publica aquí ni sustituye al teléfono comercial de Kraken.

Bloqueo actual: Facebook pide confirmar el correo de la cuenta. El propietario confirmó que puede acceder a ese buzón; debe introducir personalmente el código en Facebook. La preview activa es [Kraken Chat TEST](https://kpfm-chat-test-20261203.vercel.app/es/admin?tab=messages). Las fotos privadas ya funcionan y el propietario confirmó el teclado en un iPhone físico, en vertical y horizontal; eso no constituye una prueba de WhatsApp.

## Plantilla propuesta

- Nombre: `kraken_chat_test_owner_unread`.
- Idioma: `es`.
- Categoría solicitada: `UTILITY`. Meta debe aprobar el contenido y su clasificación; esta propuesta no garantiza la aprobación.
- Cuerpo, con exactamente dos variables posicionales:

```text
Kraken TEST: tiene {{1}} mensajes sin leer.
Revise su panel: {{2}}
Aviso solicitado para su cuenta.
```

Ejemplos: `{{1}}` = `2`; `{{2}}` = `https://kpfm-chat-test-20261203.vercel.app/es/admin?tab=messages`.

El transporte solo proporciona esa cantidad y el enlace del panel TEST. No incluye texto de conversaciones, nombres de clientes, direcciones, fotografías, códigos de acceso ni enlaces privados a fotos. Responder al aviso en WhatsApp **no** añade una respuesta al chat de la web; se responde desde el panel.

## Preparación de Meta

1. Acceder a [Meta App Dashboard](https://developers.facebook.com/apps) con la cuenta que administrará Kraken y completar personalmente el registro y las condiciones que presente Meta.
2. Crear una app dedicada a Kraken TEST con el caso de uso de WhatsApp y conectarla a su cuenta de WhatsApp/Messaging. Usar el remitente de prueba de Meta. No migrar el número que ya utiliza la aplicación WhatsApp Business.
3. Añadir y verificar en el panel el destinatario privado confirmado por el propietario. Introducir allí cualquier código; nunca guardarlo en el repositorio ni en el chat.
4. Anotar los identificadores del remitente TEST y de la cuenta. Crear un usuario de sistema restringido a esos activos y un token adecuado para automatización. El envío requiere `whatsapp_business_messaging`; los permisos de gestión corresponden a la configuración de los activos, no a funciones nuevas de la web. Revisar caducidad y revocación del token.
5. Crear la plantilla anterior y esperar a que Meta confirme su estado y categoría. Un envío manual de `hello_world` solo comprueba conectividad; no sustituye esta plantilla de avisos.
6. Configurar el webhook de TEST: `https://kpfm-chat-test-20261203.vercel.app/api/kraken-dashboard/chat/whatsapp/webhook`. Registrar un token de verificación aleatorio y suscribirse a `messages`. Comprobar que Meta puede alcanzar la ruta. Los POST se autentican con `X-Hub-Signature-256` y el secreto de la app.

## Configuración y activación controlada

Guardar únicamente en el servidor del proyecto Vercel TEST/Preview, nunca en variables `VITE_`:

```text
KRAKEN_CHAT_TEST_WHATSAPP_ENABLED=false
KRAKEN_CHAT_TEST_WHATSAPP_OWNER_E164
KRAKEN_CHAT_TEST_WHATSAPP_OWNER_VERIFIED_E164
KRAKEN_CHAT_TEST_WHATSAPP_SENDER_IS_TEST=true
KRAKEN_CHAT_TEST_WHATSAPP_PHONE_NUMBER_ID
KRAKEN_CHAT_TEST_WHATSAPP_WABA_ID
KRAKEN_CHAT_TEST_WHATSAPP_ACCESS_TOKEN
KRAKEN_CHAT_TEST_WHATSAPP_APP_SECRET
KRAKEN_CHAT_TEST_WHATSAPP_WEBHOOK_VERIFY_TOKEN
KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE=kraken_chat_test_owner_unread
KRAKEN_CHAT_TEST_WHATSAPP_TEMPLATE_LANG=es
KRAKEN_CHAT_TEST_WHATSAPP_GRAPH_VERSION
KRAKEN_CHAT_TEST_WHATSAPP_ENABLED_AT
```

Los dos campos E.164 deben contener exactamente el mismo destinatario ya verificado. `ENABLED_AT` debe ser una fecha ISO explícita del inicio de la prueba, no una fecha que se recalcule en cada arranque. Elegir la versión de Graph API soportada al configurar la app. El controlador de mantenimiento manual también exige `KRAKEN_CHAT_TEST_CRON_SECRET`, ya separado de las claves de Meta.

Antes de cambiar `ENABLED` a `true`:

- Verificar proyecto Firebase `kraken-chat-test`, origen TEST, cuentas de prueba y remitente TEST; mantener Production sin cambios.
- Crear en la base TEST los índices exportados por `CHAT_WHATSAPP_TEST_INDEXES`. Las colecciones `kraken_chat_whatsapp_*` no deben admitir acceso directo del navegador.
- El ejecutor Cloudflare Workers Free ya está activo con `*/10 * * * *` y mantenimiento común autenticado mediante HMAC-SHA256, fecha, UUID y protección contra repeticiones. La primera ejecución realmente automática del 4 de diciembre a las 03:50 UTC terminó `ok` tanto en Cloudflare como en el registro privado de Vercel: correo `ok`, fotos `ok` y WhatsApp `disabled`. La versión corregida `75b74902` usa `redirect: 'manual'` y rechaza todo 30x sin seguirlo; pasaron 11 pruebas enfocadas, incluida una respuesta 302 real sin reenvío. Los registros de invocación gratuitos no incluyen cabeceras ni cuerpos. No se usa OIDC ni se activa facturación de Google. Al habilitar WhatsApp deberá comprobarse también su cola con Meta: los trabajos vencen diez minutos después del mensaje y una revisión cada diez minutos puede entregarlos entre diez y veinte minutos después. El límite del propietario sigue siendo un aviso por diez minutos.
- Probar con un mensaje nuevo: lectura previa cancela el aviso; historial y reintentos de mensajes antiguos no generan avisos. Comprobar cantidad y enlace sin datos privados.
- Confirmar primero aceptación de Meta y después un webhook `delivered` o `read`. Una respuesta HTTP satisfactoria no demuestra entrega. Un resultado incierto queda retenido para revisión y no se reenvía automáticamente.
- Revisar en el panel los costes, límites y condiciones aplicables. No se garantiza coste cero ni disponibilidad permanente de recursos de prueba. Para desactivar, volver `ENABLED` a `false`; no redirigir avisos a otra cuenta o número como alternativa automática.

## Referencias oficiales

- [Inicio y recursos TEST de Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started/).
- [Tokens de acceso y usuarios de sistema](https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens/).
- [Plantillas utility y clasificación](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization/).
- [Ventana de servicio de 24 horas](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages/): los avisos permanentes deben poder enviarse sin depender de que esa ventana esté abierta.
- [Verificación del webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint/) y [estados de entrega](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status/).
- [Precios vigentes de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/). Verificar de nuevo al activar; la documentación cambió en octubre de 2026.
- [Compatibilidad de redirecciones de Cloudflare](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch): con la fecha `2026-12-04`, no se presupone que `redirect: 'error'` esté disponible por defecto.

Preparado el 4 de diciembre de 2026. La comprobación real de Meta sigue pendiente.
