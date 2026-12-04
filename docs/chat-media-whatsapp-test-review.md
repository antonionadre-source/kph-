# Fotos privadas, avisos y teclado — TEST

Ámbito: `kraken-chat-test` y `kpfm-chat-test-20261203.vercel.app`. No se ha publicado en `krakenpfm.ch` ni se reutiliza su Firebase/Storage.

## Estado operativo

- Fotos privadas activadas y verificadas en la [preview TEST](https://kpfm-chat-test-20261203.vercel.app/es/admin?tab=messages). Pasaron la prueba HTTP real y la prueba de interfaz con dos JPG y un HEIC sintéticos: subida, apertura desde cliente y propietario y borrado confirmado desde la galería.
- Teclado corregido: 34 comprobaciones de navegador con teclado simulado y confirmación del propietario en su iPhone físico, en vertical y horizontal, con texto y Enviar visibles y borrador conservado. Esta confirmación del dispositivo procede del propietario, no de una inspección remota del agente.
- Cola independiente y adaptador oficial de WhatsApp implementados, pero desactivados. Destinatario confirmado; falta completar la confirmación del correo de Facebook, el alta de Meta, el remitente TEST, las credenciales y la plantilla. No se ha enviado ningún WhatsApp.
- Ejecutor permanente activo con `*/10 * * * *` y primera ejecución realmente automática verificada. Tras corregir una incompatibilidad del Worker y desplegar la versión `75b74902` a las 03:42 UTC, el evento programado de las 03:50 UTC llegó autenticado a Vercel y terminó correctamente: correo y fotos `ok`, WhatsApp `disabled`. La prueba automática se distingue de la llamada manual anterior.

## Conexión gratuita elegida

El propietario descartó la facturación de Google. Se ha preparado la alternativa con Supabase **Free** para archivos y Cloudflare Workers **Free** para el ejecutor. Las cuentas y mensajes siguen en Firebase Spark. No se activó Blaze, Cloud Run, Cloud Scheduler, una tarjeta ni Vercel Pro.

La organización nueva **Kraken**, proyecto **Kraken Chat TEST** (`utiwuwuprsrmaktciklx`), está en Zúrich (`eu-central-2`). No se reutiliza Abysta ni Mandjaco. [Recursos](../infra/chat-connected-test-services.json).

- Bucket `kraken-chat-private-test`, privado, únicamente JPEG, máximo 3,5 MiB por objeto y sin versiones. Sin políticas de lectura/escritura para visitantes. La clave de servidor pertenece exclusivamente al proyecto nuevo y nunca se añade a variables `VITE_`.
- Supabase Free incluye 1 GB de archivos y límites de transferencia; no es capacidad ilimitada. Puede pausarse por inactividad. La cuota se revisará antes de producción; no se activa una mejora de pago automática.
- El dispositivo valida el original hasta 10 MiB, convierte HEIC con WASM local y prepara JPEG de hasta 2000 px y 3,5 MiB. El servidor solo recibe esa versión preparada: **no puede verificar el tamaño del original que no recibe**. Vuelve a decodificarla con Jimp, aplica orientación, reconstruye píxeles y elimina metadatos antes de la primera escritura.
- El saneador vive en el servidor Vercel TEST existente. No hay servicio Google nuevo. La clave nunca se usa en el navegador. El alojamiento de producción conserva su configuración actual.
- Cloudflare `kraken-chat-test-runner`: una llamada cada diez minutos, 144 al día. Sin ruta HTTP pública ni recursos R2/KV/D1 de pago. El Worker solo firma una llamada al endpoint TEST; no procesa fotos ni conoce claves de correo/WhatsApp.
- La fecha de compatibilidad `2026-12-04` no admite `redirect: 'error'` sin la opción específica que pasa a ser predeterminada el 22 de diciembre. Se utiliza `redirect: 'manual'`: cualquier respuesta 30x se considera fallo y nunca se sigue hacia otro destino. Los registros de invocación gratuitos están activados para comprobar el arreglo; no se registran cabeceras ni cuerpos. La configuración local coincide con la desplegada. [Compatibilidad oficial](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch).
- Vercel verifica HMAC-SHA256, hora, UUID y un registro privado contra repeticiones antes de procesar las colas. El secreto va en bindings privados y variables del servidor, nunca en una URL. La cola cancela lo ya leído y no reenvía resultados inciertos a ciegas.
- Una revisión cada diez minutos entrega normalmente avisos pendientes entre diez y veinte minutos después del mensaje; no se promete entrega exacta al minuto diez.

Referencias: [Supabase Free](https://supabase.com/pricing), [buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals), [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/), [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

## Protocolo de fotos

1. Vercel verifica sesión actual, email verificado, propietario del chat/encargo, origen, protección de solicitud y cuota transaccional. Máximo ocho fotos por mensaje y cincuenta por cliente/mes, incluidas reservas pendientes.
2. La reserva produce un ticket vinculado a UID, manifiesto, nonce, bucket, prefijo y origen TEST. Caduca a los cinco minutos; la reserva dura quince.
3. El servidor Vercel vuelve a verificar sesión y manifiesto antes de leer/decodificar. Jimp procesa el JPEG preparado en memoria, orienta y reconstruye píxeles. Generan JPEG de hasta 2000 px y miniatura de 400 px. **No se guarda el original, EXIF/GPS, XMP, ICC ni nombre original.**
4. Escritura solo de JPEG limpio, con rutas inmutables y sin sobrescribir. Reintentos únicamente reutilizan la misma revisión/hash/nonce. Comprobación posterior elimina una subida cancelada, pero conserva los objetos de una finalización concurrente válida.
5. Recibo firmado con revisiones de la aplicación, tamaños, dimensiones y hashes; no se presuponen generaciones de Google Storage en Supabase. Vercel contrasta los objetos y finaliza una sola vez. Mensajes/caché guardan IDs y dimensiones; no URLs, rutas privadas ni firmas.
6. Galería obtiene enlaces del mismo origen válidos cinco minutos tras autorizar al usuario. Borrar invalida enlaces anteriores y elimina los objetos. El guardado administrativo en vivienda crea copia independiente y solo admite viviendas del mismo cliente.

Retención provisional TEST: borradores sin enviar, quince minutos; fotos de chat, tres meses naturales desde subida, reconciliadas con finalización del servicio cuando existe; copia de vivienda hasta archivo/borrado de la vivienda. El ejecutor limpia parciales, cancelaciones tardías y reservas abandonadas. Esta política TEST no se ha publicado como política de producción.

## Comprobación del iPhone

El propietario abrió la preview en Safari de su iPhone y confirmó que funciona en vertical y horizontal después de pedirle escribir varias líneas, citar un mensaje y girar el teléfono con el teclado abierto, manteniendo visibles texto y Enviar y conservando el borrador. La suite de navegador comprueba además 34 situaciones de teclado, rotación, cita, borrador y movimiento reducido. No se afirma haber inspeccionado remotamente el dispositivo ni probado su cámara. La subida HEIC sí pasó una prueba real de navegador con un archivo sintético; es una comprobación distinta de la cámara física.

## Validación y pendientes

Pruebas de chat: 196 casos, 189 aprobados, 0 fallos y 7 omitidos que requieren navegador/emulador opcional. Tipado, build y comprobación del servidor empaquetado aprobados; las pruebas reales de navegador se ejecutaron por separado. La interfaz de subida pasó 16 casos locales y el teclado 34 comprobaciones simuladas.

Tras la corrección de compatibilidad del Worker, pasaron también 11 pruebas enfocadas del ejecutor y mantenimiento, incluida una respuesta 302 real que no provoca una segunda petición ni reenvía la firma.

El registro privado del servidor creó la ejecución automática a las 03:50:28.134 UTC y la terminó a las 03:50:30.816 UTC con estado `ok`: correo `ok`, fotos `ok`, WhatsApp `disabled`. Cloudflare mostró el evento programado a las 03:50:30.893 UTC para la versión `75b74902-0963-4683-8dba-ba9280a73154`, resultado `ok`, 1 ms de CPU y 4035 ms de duración. Estos datos corresponden al disparo automático, no a una invocación manual.

Pendiente: completar Meta y verificar un WhatsApp TEST con estado `delivered` firmado. Una respuesta HTTP aceptada no acredita entrega. La copia a una vivienda existente sigue sin prueba cloud porque no había una vivienda propia en TEST; sus pruebas locales sí pasaron. No se publica nada de esta entrega en producción.

## Evidencia real de conexión

La prueba HTTP del 4 de diciembre verificó ambos accesos TEST, reserva, subida, finalización y mensaje solo con foto; JPEG completo y miniatura sin EXIF/GPS/XMP; rechazo público, anónimo y de firma alterada; eliminación física e invalidación del enlace anterior. Se usó una imagen sintética, no una fotografía privada. La conversación quedó leída y el aviso de prueba cancelado. El correo del cliente se restauró a activado. No existía una vivienda propia en TEST: la copia a vivienda pasó sus pruebas locales, pero esa comprobación real quedó omitida explícitamente.

La prueba posterior de interfaz usó el selector real de archivos con dos JPG que contenían EXIF/GPS/XMP sintéticos y un HEIC generado localmente. Las tres subidas enviaron JPEG preparados sin esos metadatos, nunca los originales. Ambas cuentas abrieron las tres imágenes, confirmaron lectura y las eliminaron mediante el botón y su confirmación. No se usó un borrado alternativo por API, no se invocaron ejecutores de avisos y se retiraron los archivos sintéticos y perfiles de navegador de prueba.

Evidencias sanitizadas, relativas a la raíz del espacio de trabajo:

- `outputs/chat-private-media-connected-proof-2026-12-04.json`: prueba HTTP real.
- `outputs/chat-media-cloud-ui-2026-12-04/connected-media-ui-results.json`: prueba real de interfaz; `synthetic-media-gallery.png` muestra únicamente la galería sintética.
- `outputs/chat-keyboard-review-2026-12-04/keyboard-delete/keyboard-regression.json`: 34 casos de teclado simulado.
- `outputs/chat-keyboard-review-2026-12-04/physical-iphone-user-confirmation.json`: confirmación del propietario sobre su iPhone físico, distinta de la simulación.
- `outputs/chat-keyboard-review-2026-12-04/photo-ui-delete/photo-ui-simulation.json`: 16 casos locales de interfaz de fotos.
- `outputs/chat-free-cron-proof-2026-12-04.json`: prueba con `automaticExecutionObserved: true` y estado `automatic_execution_succeeded`, distinguiendo la llamada manual del evento programado.
- `outputs/chat-free-runner-2026-12-04/automatic-run-cloudflare.png`: resultado `ok` visible de la ejecución automática en Cloudflare.

Las dos credenciales temporales utilizadas para configurar Supabase y Cloudflare se revocaron y la revocación se comprobó mediante HTTP 401/403. Las claves operativas permanecen privadas en el servidor y en el binding del ejecutor.
