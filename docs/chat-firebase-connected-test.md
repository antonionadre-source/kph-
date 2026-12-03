# Firebase conectado · chat TEST

El proyecto TEST confirmado es **`kraken-chat-test`**. Es distinto de
`vivid-kite-477020-h6`, el proyecto existente de producción. Esta conexión no
requiere Storage: las fotografías siguen fuera de la fase de texto.

## Condiciones para activar la conexión

La bandera está desactivada por defecto. El servidor exige un proyecto TEST
explícito, su base `(default)` y una cuenta de servicio de ese mismo proyecto.
El dominio de producción y un despliegue Vercel Production se rechazan. El
dashboard y el chat deben utilizar exactamente el mismo proyecto, base y origen
de pruebas. No se permite heredar la clave general de Resend ni una clave de
Payrexx: los correos nuevos usan exclusivamente su transporte TEST independiente.

Configuración del servidor:

```dotenv
KRAKEN_CHAT_TEST_ENABLED=true
KRAKEN_CHAT_TEST_PROJECT_ID=kraken-chat-test
KRAKEN_CHAT_TEST_DATABASE_ID=(default)
KRAKEN_CHAT_TEST_ORIGIN=<origen TEST exacto, sin ruta>
KRAKEN_CHAT_TEST_ALLOWED_EMAILS=["antonionadre2@gmail.com","antonionadre2+kraken-chat-test@gmail.com"]
APP_URL=<el mismo origen TEST>
BOOKING_ENABLED=true
BOOKING_FIREBASE_PROJECT_ID=kraken-chat-test
BOOKING_FIREBASE_DATABASE_ID=(default)
PAYREXX_MODE=test
BOOKING_TOKEN_SECRET=<secreto exclusivo TEST, al menos 32 caracteres>
FIREBASE_SERVICE_ACCOUNT_JSON=<cuenta de servicio exclusiva de kraken-chat-test>
NODE_OPTIONS=--experimental-require-module
```

Las claves y la cuenta de servicio permanecen en configuración privada del
servidor. No se guardan en el repositorio ni en variables `VITE_`.

Configuración pública del build:

```dotenv
VITE_KRAKEN_CHAT_TEST_ENABLED=true
VITE_KRAKEN_CHAT_TEST_ORIGIN=<el mismo origen TEST>
VITE_KRAKEN_CHAT_TEST_DATABASE_ID=(default)
VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG={"projectId":"kraken-chat-test","authDomain":"kraken-chat-test.firebaseapp.com","apiKey":"<API key pública de la aplicación Firebase TEST>","appId":"<appId web TEST>"}
```

Esta última variable solo acepta opciones públicas de Firebase; rechaza claves
privadas o campos de una cuenta de servicio. El cliente confirma también la
capacidad de `/api/kraken-dashboard/chat/config` antes de montar el chat.

## Auth y roles de las pruebas

- Propietario: `antonionadre2@gmail.com`.
- Cliente: `antonionadre2+kraken-chat-test@gmail.com`.

Son dos identidades Firebase distintas en el proyecto TEST. El alias conserva
su propio UID y su conversación; nunca se utiliza para fusionar historiales.
El servidor comprueba el token con revocación y vuelve a consultar el usuario
actual. Rechaza cuentas deshabilitadas, correos sin verificar, un correo antiguo
del token y cualquier dirección que no figure en la lista explícita.

El único administrador del piloto es la dirección principal. Un claim inesperado
de administrador en el alias hace que la API rechace su sesión. Esta política es exclusiva
del TEST; no cambia los administradores de producción.

El login de correo y contraseña utiliza la configuración Firebase TEST. El
cliente OAuth dedicado de producción no se utiliza en este modo. Los enlaces de
verificación y contraseña aceptan exclusivamente el origen TEST configurado y
la API key de su aplicación. Firebase debe tener autorizado ese dominio.

## Reglas e integración del servidor

`firestore.chat-connected-test.rules` deja leer la conversación propia al cliente
verificado y todas al propietario verificado. Bloquea **todas** las escrituras del
navegador, los datos privados, las otras cuentas antiguas de administrador y los
usuarios desconocidos, incluso si poseen un claim `admin`. El servidor escribe
mediante Admin SDK después de verificar sesión, identidad, propiedad y límites.

Publicación dirigida únicamente al proyecto TEST:

```text
firebase deploy --only firestore:rules,firestore:indexes --project kraken-chat-test --config firebase.chat-connected-test.json
```

El módulo `createConnectedChatTestHandlers` recibe `booking.initialize`, reutiliza
su conexión TEST y su cookie firmada. Su middleware se monta después del lector
JSON y antes del middleware general de reservas. Las rutas de correo conservan
su verificación independiente: el webhook debe recibir bytes originales antes
del lector JSON. El antiguo POST de mensajes por encargo devuelve
`CHAT_USE_CONVERSATION` para impedir un historial paralelo. Las solicitudes de
nueva fecha usan el nuevo chat cuando está activo.

El guard del piloto comprueba también las rutas privadas antiguas del dashboard
antes de delegarlas. Las cuentas antiguas de otros administradores no pueden
usarlas para saltarse la lista TEST. Las rutas públicas/operador de reservas,
recuperación y actividad quedan bloqueadas en este piloto de chat; solo se
conserva `GET /api/booking/config` para obtener la cookie de protección. Las
rutas de registro/verificación del SDK Firebase mantienen su funcionamiento.

Los avisos de correo enlazan a `/dashboard?tab=bookings&chat=1`, que abre el chat
al entrar en la cuenta. La configuración de recepción, transporte y mantenimiento
se describe en `chat-email-connected-test.md`.

## Comprobación

`tests/chat-connected-firebase.test.ts` comprueba configuración, proyectos,
credenciales, revocación, usuario actual, roles, token obsoleto, cookie y cierre de
la ruta antigua. `tests/chat-connected-rules.test.ts` comprueba los permisos con
el SDK real contra un emulador cargado con las reglas TEST, incluyendo intentos
de otras cuentas antiguas, anónimas y no verificadas.

Estas pruebas de código no acreditan por sí solas el acceso al proyecto cloud:
la entrega conectada debe registrar login real, dos sesiones, lectura de
Firestore y entrega/respuesta real de correo antes de declararla terminada.

## Compatibilidad de Firebase Auth con Vercel

En la prueba real del 03.12.2026, la configuración pública y la conexión de
reservas respondían correctamente, pero el dashboard devolvía
`503 CHAT_TEST_NOT_READY`. El diagnóstico privado identificó la fase
`auth_import` con `ERR_REQUIRE_ESM`: `firebase-admin` carga `jwks-rsa@4.1.0`,
cuyo módulo CommonJS hace `require('jose')`; `jose@6.2.18` es ESM.

Vercel desactiva por defecto `require(ESM)` y documenta habilitarlo mediante
`NODE_OPTIONS=--experimental-require-module` en su
[configuración avanzada de Node.js](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module).
La variable se configura **solo en Preview del proyecto Vercel TEST** y exige
un nuevo despliegue. No se ha cambiado la configuración de producción, parcheado
el SDK, reducido la comprobación del token ni ampliado permisos.

La reproducción local con `node --no-experimental-require-module` falla al
importar el Auth empaquetado con el mismo código. Al habilitar explícitamente
la opción, la importación funciona. Los logs `[chat:test]` registran únicamente
la fase, nombre/código de listas cerradas y categorías booleanas; excluyen
mensajes originales, pilas, correos, tokens y credenciales.
