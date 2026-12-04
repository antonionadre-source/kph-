# Ejecutor gratuito del chat TEST

Código preparado para **Cloudflare Workers Free**; crear estos archivos no activa ninguna cuenta, tarea ni envío. No necesita Cloud Scheduler, facturación de Google ni Vercel Pro. WhatsApp sigue pendiente del acceso a Meta y de comprobar su remitente, destinatario, plantilla y entrega. Este ejecutor tampoco activa las fotos privadas.

Un Cron Trigger `*/10 * * * *` hace **144 ejecuciones al día**. Cada ejecución firma un único POST al mantenimiento de `https://kpfm-chat-test-20261203.vercel.app`. No contiene datos de clientes, claves de Firebase/Resend/Meta ni rutas de producción. No ofrece una ruta HTTP pública ni sigue redirecciones.

## Preparación en la cuenta existente

1. Comprobar que la cuenta usa **Workers Free** y que queda un Cron Trigger disponible. No cambiar al plan Paid ni añadir recursos de pago.
2. Generar un secreto aleatorio de al menos 32 bytes, codificado como base64url sin relleno. Guardar el mismo valor, con nombre `KRAKEN_CHAT_TEST_RUNNER_SECRET`, en un **Secret binding** del Worker y en el servidor Vercel TEST/Preview. No incluirlo en código, `vars`, URLs ni registros. El servidor debe habilitar y verificar expresamente este transporte de TEST antes de procesar colas.
3. Revisar el destino fijo de `worker.ts` y la configuración `wrangler.jsonc`; desplegar únicamente este Worker en la cuenta verificada. El `scheduled()` entrega su tarea a `ctx.waitUntil()`.
4. Probar una invocación manual controlada, verificar la firma en Vercel y después comprobar una ejecución programada. La propagación de un Cron Trigger puede tardar hasta quince minutos. Revisar errores; un tiempo de espera no se presenta como éxito y no provoca un reenvío ciego.

## Contrato de firma

- `X-Kraken-Runner-Timestamp`: segundos Unix del envío.
- `X-Kraken-Runner-Nonce`: UUID v4 nuevo por ejecución.
- `X-Kraken-Runner-Signature`: HMAC-SHA256 hexadecimal en minúsculas, usando el secreto como texto UTF-8, sobre:

```text
POST\n/api/kraken-dashboard/chat/maintenance\n<timestamp>\n<nonce>
```

Los `\n` representan saltos de línea reales. No hay cuerpo ni una línea vacía adicional. El servidor comprueba firma, antigüedad y nonce antes de acceder a datos o proveedores.

Una ejecución espera como máximo **15 segundos**. Solo acepta un resumen pequeño de entorno TEST y devuelve cantidades de canales revisados/desactivados. Ese resumen no certifica que un email o WhatsApp haya sido entregado; la confirmación pertenece al proveedor y a su webhook. No imprime cabeceras, secretos, cuerpos ni excepciones de red originales.

La petición usa `redirect: "manual"` y rechaza cualquier respuesta fuera de 2xx, por lo que nunca sigue `Location` ni reenvía la firma a otro destino. Esto es compatible con la fecha `2026-12-04`: en Workers, `redirect: "error"` requiere la opción `fetch_redirect_error` antes del 22 de diciembre de 2026 y, sin ella, el constructor falla antes de enviar. Ver [compatibilidad de redirecciones](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch).

## Límites gratuitos y tiempo de entrega

La documentación actual de Cloudflare indica **cinco Cron Triggers por cuenta**, **100.000 peticiones diarias** y **10 ms de CPU por ejecución** en Free. Esperar una petición de red no consume ese tiempo de CPU. Este Worker solo calcula una firma pequeña y realiza una petición; la sanitización de fotos y el procesamiento de las colas permanecen fuera del Worker. Los límites se comparten con los demás Workers de la cuenta y deben comprobarse allí. No se garantiza disponibilidad sin interrupciones ni que las condiciones futuras del plan sean idénticas.

Las colas vencen diez minutos después de un mensaje. Revisarlas cada diez minutos implica normalmente un aviso entre diez y veinte minutos después; no es una promesa de entrega al minuto diez. Las colas de la aplicación mantienen sus propios bloqueos y deduplicación.

Fuentes oficiales consultadas el 4 de diciembre de 2026: [precios Workers](https://developers.cloudflare.com/workers/platform/pricing/), [límites](https://developers.cloudflare.com/workers/platform/limits/), [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) y [Secret bindings](https://developers.cloudflare.com/workers/configuration/secrets/).
