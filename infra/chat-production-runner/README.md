# Ejecutor de chat de Kraken — producción

Preparado para `https://krakenpfm.ch/api/kraken-dashboard/chat/maintenance`.
Este directorio no acredita que el Worker esté desplegado ni que los avisos estén activos.
No sustituye ni modifica `kraken-chat-test-runner`.

El Worker tiene un disparo cada diez minutos, ninguna ruta HTTP pública y una
sola petición firmada por ejecución. No sigue redirecciones, no reintenta un
resultado incierto y acepta únicamente una respuesta identificada como
`production`. No conoce claves de Firebase, Resend, Supabase ni datos de clientes.

Configurar el binding privado `KRAKEN_CHAT_PRODUCTION_RUNNER_SECRET` con un valor
aleatorio independiente de TEST (base64url, al menos 43 caracteres). Guardar el
mismo valor únicamente como variable de servidor en Vercel Production. No se
escribe en este archivo, en el código ni en una URL.

El servidor debe tener una configuración de chat de producción validada y
`KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED=true`. Comprueba firma, fecha, nonce y
una reserva privada contra repeticiones antes de ejecutar cualquier cola.
Cada cola reclama sus trabajos de forma atómica. WhatsApp permanece desactivado.

Los avisos por correo requieren `KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED=true`,
`KRAKEN_CHAT_PRODUCTION_OWNER_EMAIL`, `KRAKEN_CHAT_PRODUCTION_EMAIL_CRON_SECRET`
y el remitente y adaptador de Resend ya usados por las reservas. En esta entrega
las respuestas al correo van a `kai@krakenpfm.ch`; no se presenta como activo
un puente de respuestas que no está configurado.

La revisión programada y el plazo de diez minutos desde cada mensaje implican
normalmente una espera de diez a veinte minutos. La aceptación de Resend no
prueba entrega al buzón. Verificar la ejecución automática y la recepción real
antes de declarar operativa la publicación.

Cada cola de producción limita a treinta segundos el inicio de nuevos grupos o
limpiezas; lo no reclamado queda pendiente para el próximo disparo. La operación
ya iniciada termina con su control de idempotencia. El Worker espera hasta tres
minutos; antes de activarlo hay que verificar que la función Vercel admite al
menos ese tiempo. Esto no modifica ni contrata un plan de Vercel.
