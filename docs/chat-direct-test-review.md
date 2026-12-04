# Mensajes Direct · revisión TEST del 04.12.2026

El diseño fue aprobado por el usuario el 4 de diciembre de 2026. Está implementado en la preview aislada de Kraken, con dos cuentas TEST. La web de producción no se ha publicado con estos cambios.

## Publicación de revisión

| Dato | Estado |
| --- | --- |
| Preview estable | https://kpfm-chat-test-20261203.vercel.app |
| Despliegue actual | `5bs4b5w9p` · `dpl_GnBoAVxSMrBzXDs3EDNAvqA85dDY` |
| Región | Frankfurt, `fra1` |
| Rama | `codex/chat-direct-test-2026-12-04` |
| Historial real | 200 mensajes totales: 19 originales conservados y 181 nuevos TEST |
| Comprobación local final | 113 pruebas superadas, cero fallos y cero omisiones; TypeScript correcto |

Las capturas finales de los ocho tamaños/roles y la comprobación del historial real en la interfaz corresponden al despliegue actual `5bs4b5w9p`. Los siete escenarios funcionales conectados corresponden a `6yxik2imi`, anterior a una corrección menor del selector de encargo. Se conserva la procedencia de cada evidencia.

## Los tres errores corregidos

1. **Dueño en su área personal:** se conserva el rol administrador real y se ofrece «Mensajes del panel». Ya no se intenta cargar una conversación de cliente con el UID del dueño. La comprobación real confirmó sesión admin, ausencia del error y ninguna petición de conversación consigo mismo. La cuenta cliente independiente siguió funcionando.
2. **Agradecimiento antes de escribir:** se retiró el aviso calculado únicamente por la hora del navegador. Se conservan los mensajes del sistema que el servidor registra después de un mensaje del cliente fuera del horario de Zúrich. El chat vacío se comprobó también con los componentes React locales.
3. **Compositor fuera de pantalla:** Mensajes ocupa la ventana, con navegación de 72 px, lista de 320 px, conversación y panel de información opcional. Consultas de Contacto tiene una vista propia. Las demás secciones conservan su distribución.

| Panel a 1200 × 668 | Antes | Después |
| --- | ---: | ---: |
| Altura del documento | 2329 px | 668 px |
| Cuadro de texto anterior | y=819–883 | — |
| Cápsula nueva | — | y=608–652; 44 px |
| Burbuja de una línea | — | 37 px |
| Ancho de conversación con información cerrada | — | 808 px |

Pruebas originales: [diagnóstico y medidas](../../../../outputs/messages-redesign-preview-2026-12-04/before/diagnosis-results.json), [panel anterior](../../../../outputs/messages-redesign-preview-2026-12-04/before/owner-admin-messages-1200x668.png), [dueño anterior en escritorio](../../../../outputs/messages-redesign-preview-2026-12-04/before/owner-dashboard-1200x668.png) y [dueño anterior en móvil](../../../../outputs/messages-redesign-preview-2026-12-04/before/owner-dashboard-390x844.png). Resultado nuevo: [medidas reales y comprobaciones](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/read-only-responsive-results.json).

## Comprobación real con Firebase TEST

Los siete escenarios conectados pasaron: acceso con dos perfiles, indicador sin leer del propietario, mensaje del cliente, respuesta y lectura, cita persistida por el servidor, denegación de otra conversación y vistas de 375/1280 px con reducción de movimiento. El tiempo observado desde Enviar hasta el indicador del destinatario fue de **716 ms** hacia el propietario y **578 ms** hacia el cliente. Son muestras de esta prueba, no una garantía de latencia.

[Resultado conectado](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/connected-browser-results.json). En esta revisión no se ejecutó mantenimiento de correo ni se afirma una nueva prueba de entrega de email; la [prueba real anterior de envío y respuesta](../../../../outputs/chat-connected-test-2026-12-03/email-real-proof-results.json) se conserva por separado.

Las ocho combinaciones de rol y tamaño verificaron la altura del documento igual a la ventana, ausencia de desbordamiento horizontal, cápsula visible de 44 px y ausencia de errores o del aviso incondicional fuera del historial. Las burbujas reales de una línea observadas midieron 37 px; en las muestras estrechas del historial nuevo solo había textos de varias líneas. Los fixtures locales también comprobaron la burbuja de una línea en los ocho casos. Esta captura de geometría no envió mensajes ni cambió ajustes. Al abandonar las vistas se comprobó que desaparecían las clases de bloqueo y se restauraban las variables de ventana.

| Tamaño | Panel del propietario | Cliente |
| --- | --- | --- |
| 1440 × 900 | [Propietario](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-1440x900.png) | [Cliente](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-1440x900.png) |
| 1200 × 668 | [Propietario](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-1200x668.png) | [Cliente](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-1200x668.png) |
| 390 × 844 | [Propietario](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-390x844.png) | [Cliente](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-390x844.png) |
| 844 × 390 | [Propietario](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-844x390.png) | [Cliente](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-844x390.png) |

También se entregan [lista inicial móvil](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-list-390x844.png), [acceso corregido del dueño en escritorio](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-personal-1200x668.png) y [acceso corregido en móvil](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/owner-personal-390x844.png).

## Historial, interacción y fotos

Con los componentes React reales y un historial local de 200 mensajes se comprobaron apertura al final, carga de anteriores sin salto, llegada concurrente durante la paginación y botón de mensajes nuevos. También pasaron el cierre de información con Escape y recuperación del foco, respuestas rápidas sin envío y cita de un mensaje. [Resultados de integración local](../../../../outputs/messages-redesign-preview-2026-12-04/integrated-local/results.json).

El historial TEST real terminó con **200 mensajes totales**: los 19 originales se conservaron y se añadieron 181 textos TEST. La cola final quedó en cero pendientes, en procesamiento, desconocidos o fallidos; el contador histórico de enviados permaneció en tres. No se borraron registros ni se hicieron solicitudes de envío o mantenimiento de correo. La preferencia de avisos del cliente se restauró a `true`.

La API real del cliente devolvió siete páginas: seis de 30 y una de 20. Se comprobaron 200 identificadores y secuencias únicos, continuos del 1 al 200, y los hashes originales de los 19 mensajes anteriores. La interfaz móvil se abrió en los últimos 30 mensajes, del 171 al 200, al final del historial. Al cargar anteriores mostró 60 registros, del 141 al 200, sin duplicados y con **0 px de desplazamiento del ancla visible**. Esta comprobación de interfaz fue de lectura; no añadió mensajes. Las fotos no forman parte de este historial real.

Evidencias: [carga controlada](../../../../outputs/messages-redesign-preview-2026-12-04/qa/history-200-results.json), [paginación real de la API](../../../../outputs/messages-redesign-preview-2026-12-04/qa/history-200-pagination-results.json), [comprobación del historial en la interfaz](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/history-200-ui-results.json), [apertura en el último mensaje](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-history-200-bottom-390x844.png) y [carga de mensajes anteriores](../../../../outputs/messages-redesign-preview-2026-12-04/connected-direct/qa-final/customer-history-200-earlier-390x844.png).

La interfaz de fotos pasó **11 comprobaciones locales** con el logo original de Kraken como recurso de prueba: cuadrícula, visor, flechas, gesto táctil, cierre y foco, descarga, callback para vivienda, progreso y cancelación. [Resultados de fotos locales](../../../../outputs/messages-redesign-preview-2026-12-04/qa/photos-smoke/results.json). Esto verifica la presentación y los callbacks; **Storage privado y la subida de fotos reales no están conectados**.

## Pendientes concretos

- **Fotos privadas:** conectar y verificar el almacenamiento, tratamiento y acceso privado antes de activar subidas reales. Firebase exige el plan Blaze con facturación para Cloud Storage; no se ha cambiado el plan ni activado facturación. [Requisito oficial de Firebase](https://firebase.google.com/docs/storage/web/start).
- **iPhone físico:** comprobar el compositor con el teclado real. Se probaron tamaños de pantalla y la lógica de `visualViewport`, incluida su limpieza, sin presentar la emulación como una prueba en un teléfono físico.
- **Avisos permanentes cada diez minutos:** sigue pendiente el ejecutor permanente antes de producción. El rediseño conserva el puente por correo existente.
La comprobación final local cerró con **113 pruebas superadas**, sin fallos ni omisiones, y TypeScript correcto. El historial real y su paginación también están terminados. La preparación del commit y del parche final corresponde al cierre de la revisión.

## Archivos modificados

Rutas de código relativas al repositorio. Las rutas de evidencia indicadas arriba pertenecen a `outputs/messages-redesign-preview-2026-12-04/` del workspace, salvo la prueba histórica de correo. El [resumen estructurado](../../../../outputs/messages-redesign-preview-2026-12-04/review-summary.json) separa pruebas reales, fixtures locales y pendientes.

- [components/account/AccountDashboard.tsx](../components/account/AccountDashboard.tsx)
- [components/account/AdminDashboard.tsx](../components/account/AdminDashboard.tsx)
- [components/account/CustomerDashboard.tsx](../components/account/CustomerDashboard.tsx)
- [components/account/DashboardShell.tsx](../components/account/DashboardShell.tsx)
- [components/account/chat-shell.css](../components/account/chat-shell.css)
- [components/account/chat/AdminChatInbox.tsx](../components/account/chat/AdminChatInbox.tsx)
- [components/account/chat/ChatPhotos.tsx](../components/account/chat/ChatPhotos.tsx)
- [components/account/chat/ChatProvider.tsx](../components/account/chat/ChatProvider.tsx)
- [components/account/chat/ChatThread.tsx](../components/account/chat/ChatThread.tsx)
- [components/account/chat/chat-photos.css](../components/account/chat/chat-photos.css)
- [components/account/chat/chat.css](../components/account/chat/chat.css)
- [components/account/messages-shell-copy.ts](../components/account/messages-shell-copy.ts)
- [docs/chat-direct-test-review.md](../docs/chat-direct-test-review.md)
- [server/chat-service.ts](../server/chat-service.ts)
- [server/chat-store.ts](../server/chat-store.ts)
- [src/chat/client.ts](../src/chat/client.ts)
- [src/chat/direct-copy.ts](../src/chat/direct-copy.ts)
- [src/chat/inbox-presentation.ts](../src/chat/inbox-presentation.ts)
- [src/chat/photo-presentation.ts](../src/chat/photo-presentation.ts)
- [src/chat/presentation.ts](../src/chat/presentation.ts)
- [src/chat/state.ts](../src/chat/state.ts)
- [src/chat/types.ts](../src/chat/types.ts)
- [tests/chat-backend.test.ts](../tests/chat-backend.test.ts)
- [tests/chat-client.test.ts](../tests/chat-client.test.ts)
- [tests/chat-connected-cloud.browser.mjs](../tests/chat-connected-cloud.browser.mjs)
- [tests/chat-direct-presentation.test.ts](../tests/chat-direct-presentation.test.ts)
- [tests/chat-inbox-presentation.test.ts](../tests/chat-inbox-presentation.test.ts)
- [tests/chat-photo-presentation.test.ts](../tests/chat-photo-presentation.test.ts)
- [tests/chat-state.test.ts](../tests/chat-state.test.ts)
- [tests/fixtures/chat-direct-preview.html](../tests/fixtures/chat-direct-preview.html)
- [tests/fixtures/chat-direct-preview.tsx](../tests/fixtures/chat-direct-preview.tsx)
- [tests/messages-shell.test.mjs](../tests/messages-shell.test.mjs)
