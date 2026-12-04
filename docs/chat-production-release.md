# Chat, fotos y avisos — preparación de producción

Esta integración conserva la identidad, los clientes, los encargos y los pagos de
`krakenpfm.ch`. El punto de partida publicado es `02ea5f1`. Los datos y las cuentas
del piloto TEST no se copian a producción.

## Activación

- Frontend: `VITE_KRAKEN_CHAT_PRODUCTION_ENABLED=true` durante la compilación.
- Servidor: `KRAKEN_CHAT_PRODUCTION_ENABLED=true`.
- Firebase: proyecto existente `vivid-kite-477020-h6`, base existente
  `ai-studio-c3c196d8-4523-4697-b51a-e29a8cc2483a`, origen `https://krakenpfm.ch`.
- Se conservan las variables y las credenciales actuales de reservas y pagos.
- Las variables TEST permanecen ausentes o desactivadas en producción.

Una configuración parcial del chat devuelve un error privado en sus propias
rutas. No impide iniciar la web, la comprobación de salud ni las reservas.

## Reglas y datos

Antes de activar los listeners, leer y comparar las reglas e índices publicados
de la base indicada. La propuesta en `firestore.rules` añade lecturas de la
conversación propia y lecturas administrativas. Conserva el helper global de
permisos anterior y limita la ampliación del propietario al chat. Las escrituras
siguen pasando por el servidor con sesión actual, permisos y límites de uso.

No desplegar reglas TEST ni dirigir la configuración a la base predeterminada.
Conservar todos los índices existentes. Verificar las consultas de bandeja,
mensajes, correo y mantenimiento en la base indicada antes de activar.

La ampliación exacta de las reglas publicadas se conserva en
`firestore.chat-production.rules`, con la base nombrada explícitamente en
`firebase.chat-production.json`. Este archivo preserva íntegramente las reglas
obtenidas de la release vigente mediante la API oficial y añade únicamente las
lecturas del chat. No usar el archivo general
`firestore.rules` como sustitución de las reglas actuales de producción. Los
índices se comprueban por separado para conservar todos los existentes.

La base actual es Enterprise en `us-west1`. Las cinco consultas reales de bandeja,
mensajes, avisos y limpieza de fotos respondieron 200 sin necesitar índices nuevos;
la comprobación usó únicamente proyecciones de identificadores y no devolvió
campos de clientes. No se sustituyeron ni borraron índices.

El administrador puede iniciar una conversación de un cliente Kraken existente
con identidad actual verificada y un perfil de producción coincidente. El
historial se importa una vez, se reanuda tras interrupciones y no genera avisos
históricos. No se inicializan clientes arbitrarios de otras aplicaciones.

## Fotos

Usar un proyecto Supabase de producción separado del piloto TEST, en Irlanda (Unión Europea, `eu-west-1`) y
con plaza Free disponible. Bucket privado `kraken-chat-private-production`, solo
JPEG, máximo 3,5 MiB, sin versionado ni políticas públicas. Configurar únicamente
en servidor:

- `KRAKEN_CHAT_MEDIA_ENABLED=true`
- `KRAKEN_CHAT_MEDIA_PROVIDER=supabase`
- `KRAKEN_CHAT_MEDIA_BUCKET=kraken-chat-private-production`
- `KRAKEN_CHAT_MEDIA_SECRET`
- `KRAKEN_CHAT_MEDIA_SUPABASE_URL`
- `KRAKEN_CHAT_MEDIA_SUPABASE_SECRET`

El servidor reconstruye las imágenes y elimina metadatos antes de almacenarlas.
Los enlaces duran cinco minutos y son capacidades compartibles durante ese plazo.
La sección de privacidad en seis idiomas describe esta condición y la política
de conservación que aplica el código. Revisar el texto antes de publicar.

## Correo y ejecutor

Los avisos salientes reutilizan el remitente Resend y el registro de exclusiones
de Kraken. Activar `KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED=true`, fijar
`KRAKEN_CHAT_PRODUCTION_OWNER_EMAIL`, `KRAKEN_CHAT_PRODUCTION_OWNER_LOCALE` y un
`KRAKEN_CHAT_PRODUCTION_EMAIL_CRON_SECRET` propio. Las respuestas por correo van
al buzón `kai@krakenpfm.ch`; esta publicación no activa el puente de recepción
de correo TEST. WhatsApp permanece desactivado.

El Worker de `infra/chat-production-runner` es independiente del piloto. Activar
`KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED=true` y guardar un secreto propio
`KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET` en ambos servidores. Su destino es fijo,
usa firma HMAC y bloqueo de repeticiones, y rechaza redirecciones. Una revisión
cada diez minutos no garantiza una entrega exacta al minuto diez.

El despliegue vigente observado tenía un límite de función de 300 segundos.
El Worker espera hasta 180 segundos; las colas dejan de iniciar nuevos grupos
cuando agotan su presupuesto de 30 segundos. Los resultados de envío inciertos
no se reenvían automáticamente.

## Comprobación previa a la promoción

Ejecutar pruebas de chat, acceso, cuota, privacidad y arranque parcial; tipado,
compilación y verificación del paquete. Confirmar en el candidato salud 200,
rechazo 401 sin sesión y archivos de página completos. Tras conectar los
proveedores, comprobar la lectura y los permisos con la cuenta autorizada.
Las pruebas de conversación, fotos y correo de desarrollo siguen en TEST;
no enviar mensajes a clientes reales para verificar una publicación.

Al preparar este archivo los servicios de producción todavía no se habían
activado. El estado y las evidencias de publicación se registran por separado
en la carpeta de entrega del espacio de trabajo.
