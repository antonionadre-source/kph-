# Chat de texto conectado a TEST · 03–04.12.2026

La fase 1 utiliza Firebase Authentication, Firestore y Resend reales en un entorno separado de krakenpfm.ch. El chat funciona entre dos identidades TEST verificadas; la publicación de Kraken permanece sin cambios.

## Recursos y alcance

| Recurso | Configuración |
| --- | --- |
| Firebase | `kraken-chat-test`, plan Spark, base `(default)`, región `europe-west6` |
| Propietario TEST | Cuenta primaria autorizada, rol administrador |
| Cliente TEST | Alias del mismo buzón, UID distinto y rol cliente |
| Preview | https://kpfm-chat-test-20261203.vercel.app |
| Vercel | Proyecto separado `kpfm-chat-test-20261203`, aplicación en Preview, Node 24, ejecución Frankfurt (`fra1`) |
| Despliegue final revisado | `jize3qjn4`, identificador `dpl_5saVQVJC3dmpHtMANbVHJT42MJdM` |
| Envío de correo | Clave nueva de solo envío, restringida a `krakenpfm.ch` |
| Recepción de correo | Clave TEST independiente con el permiso Full Access autorizado |
| Respuestas | Subdominio administrado por Resend; recepción de Outlook conservada |
| Webhook | `/api/kraken-dashboard/chat/email/webhook`, firma verificada sobre los bytes originales |

Las claves están fuera del repositorio y en variables privadas del proyecto TEST, únicamente para Preview. El código rechaza producción, el proyecto Firebase de producción, claves genéricas heredadas y destinatarios distintos del buzón autorizado y su alias. Las reglas Firestore permiten solo lecturas propias o del administrador TEST; todas las escrituras se realizan mediante el servidor.

## Comprobaciones confirmadas

- Acceso real por correo y contraseña con dos perfiles de navegador aislados.
- Mensaje del cliente recibido mediante la suscripción Firestore del administrador.
- Respuesta del administrador recibida en el cliente, contador sin leer y confirmación «Leído» en ambos lados.
- Denegación real de otra conversación mediante la API; lectura cruzada y escrituras directas denegadas por las reglas de Firestore.
- Vistas de 375 y 1280 px y preferencia de reducir movimiento.
- Build verificado: 552 archivos CDN y 1.761 dependencias de ejecución, comprobadas por hash.
- Mantenimiento del correo: rechazo de solicitudes sin autorización y respuesta correcta con el secreto TEST.
- Prueba real de diez minutos: tres trabajos enviados en dos correos, con los dos mensajes del cliente agrupados en un solo aviso al propietario.
- Los dos correos llegaron a INBOX del buzón autorizado; la aceptación de Resend y la llegada al buzón se comprobaron por separado.
- Respuesta real desde Gmail mediante la ruta firmada: el webhook añadió exactamente un mensaje del cliente con canal `E-Mail`, secuencia 10 e indicador TEST.
- Respuesta por correo visible una sola vez en el panel del propietario, en español y a 1280 px, sin desbordamiento horizontal.
- Comprobación final local: 106 pruebas superadas, sin fallos. Otras dos pruebas de reglas requieren el emulador local y quedaron omitidas en esa ejecución; las denegaciones entre cuentas y las escrituras directas también se comprobaron contra el Firebase TEST real.

## Verificación final en Frankfurt

Los seis escenarios de navegador se repitieron correctamente en el despliegue
final `jize3qjn4`, con la función en Frankfurt (`fra1`) y Firestore en Zúrich
(`europe-west6`). Incluyen el acceso real con dos perfiles aislados, mensajes en
ambos sentidos, indicadores sin leer y leído, denegación de otra conversación,
vistas de 375 y 1280 px y reducción de movimiento.

Se midió con reloj real desde la interacción del puntero en Enviar hasta que se
dibujó el indicador sin leer en el navegador del destinatario:

| Recorrido | Antes, `iad1` | Final, `fra1` | Final incluyendo preparación del texto |
| --- | ---: | ---: | ---: |
| Cliente → propietario | 1.476 ms | 808 ms | 848 ms |
| Propietario → cliente | 2.115 ms | 573 ms | 586 ms |

Ambos recorridos finales observados quedaron por debajo de dos segundos. Son
mediciones de esta prueba, una por sentido; no constituyen una garantía ni un SLA.
La comparación usa el mismo punto inicial de interacción del puntero y el mismo
indicador visible en el destinatario, con la preparación del texto separada.

La evidencia final está en `qa-final/connected-browser-results.json`; la medición
anterior de `iad1`, en `qa-final/connected-browser-iad1-timing.json`. Las capturas
finales son `qa-final/customer-de-375.png` y `qa-final/owner-es-1280.png`, dentro de
`outputs/chat-connected-test-2026-12-03/` del workspace.

## Prueba real de correo completada

La ejecución `mail-proof-456fba08-b0ac-4e79-b80d-2009070184e2` utilizó el reloj real,
sin adelantar el reloj ni las fechas de vencimiento. El aviso al cliente vencía el
03.12.2026 a las 23:35:20.805 UTC y el grupo del propietario a las
23:35:22.521 UTC. Los tres trabajos figuraban como enviados al terminar a las
23:35:28.004 UTC. Se comprobó que no se procesó ningún aviso antes del vencimiento, que los dos
trabajos del propietario compartían el mismo identificador de proveedor y que
una llamada repetida de mantenimiento enviaba cero correos.

La revisión de Gmail confirmó los dos avisos en INBOX. Una respuesta real al
aviso del cliente pasó por el webhook y produjo exactamente el mensaje
`m_000000000010`, autor cliente, canal `E-Mail`, secuencia 10, TEST y longitud de
136 caracteres. El texto conserva los saltos de línea del correo; al normalizar
los espacios coincide con el cuerpo enviado y se ha eliminado la notificación
citada. Esto no afirma identidad byte a byte. La ruta de respuesta, el contenido
del correo y los secretos no se incluyen en la evidencia. La captura
`qa/email-reply-owner-es-1280.png`, revisada visualmente, muestra una sola
respuesta `E-Mail` en el panel del propietario en español, a 1280 px y sin
desbordamiento horizontal.

Tras la revisión se canceló un único trabajo TEST pendiente que ya estaba leído,
sin borrar registros ni realizar solicitudes al proveedor de correo. Al cerrar
esa prueba de correo había: 0 en cola, 0 en procesamiento, 0 desconocidos, 0 fallidos, 3 enviados y
5 cancelados. El ejecutor temporal terminó.

El resultado saneado está en
`outputs/chat-connected-test-2026-12-03/email-real-proof-results.json` del
workspace. La ejecución usó la Preview `464lba42n` del proyecto TEST.

## Cambios que requieren atención del revisor

- La configuración TEST se comparte entre Auth y Firestore para impedir mezclas de proyectos o sesiones.
- El idioma regional `de-CH` se convierte en `de` al crear y reintentar mensajes, incluidos los mensajes desde un encargo y las solicitudes de nueva fecha. También se reconoce correctamente el alemán del panel del propietario.
- Vercel requiere `NODE_OPTIONS=--experimental-require-module` para la versión actual de Firebase Auth. El requisito queda limitado a TEST y comprobado en el preflight. Véase la [documentación oficial](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module).
- El paquete incluye las dependencias trazadas dentro de la función; no depende de enlaces a otros worktrees.
- Las respuestas requieren ruta firmada, identidad verificada y autenticación calculada por Resend; las cabeceras de autenticación del remitente no se consideran prueba.
- El aviso de cookies necesarias se reconoce mediante el control real de la página antes de la prueba de clics. No se escribe directamente en el almacenamiento para ocultarlo.

## Evidencia y operación

Las capturas y el resultado final de navegador están en `outputs/chat-connected-test-2026-12-03/qa-final/` del workspace; `qa/` conserva la prueba anterior y la captura de la respuesta por correo. El resumen conjunto está en `final-test-summary.json` y la conexión actual en `connection-state.json` de esa carpeta de resultados. Los comandos reproducibles están en `chat-connected-test-deployment.md`, `chat-test-bootstrap.md` y `chat-connected-email-real-clock-proof.md`.

Tras los últimos escenarios de navegador se cancelaron explícitamente seis
trabajos TEST ya leídos, sin borrar registros ni enviar correos. La cola final
quedó con 0 pendientes, 0 en procesamiento, 0 desconocidos, 0 fallidos, 3 enviados
y 11 cancelados. La preferencia de correo del cliente se restauró a `true`
mediante la API TEST autenticada, con respuesta 200 y sin crear otro mensaje ni
correo. Esta limpieza posterior se registra aparte del resultado histórico de
correo, que conserva sus cinco cancelaciones al terminar esa prueba.

La prueba temporal del correo ejecutó mantenimiento autenticado con reloj real y confirmó envío, llegada al buzón y recepción de una respuesta real. Un ejecutor permanente de diez minutos queda pendiente para una futura publicación en producción; esta prueba no lo sustituye. El trabajo está limitado al chat de texto de la fase 1.
