# Comprobar y preparar únicamente Firebase TEST

`scripts/chat-test-bootstrap.ts` solo acepta el proyecto **kraken-chat-test**, la base `(default)` y estas dos identidades:

| Función | Correo |
| --- | --- |
| Propietario | antonionadre2@gmail.com |
| Cliente TEST | antonionadre2+kraken-chat-test@gmail.com |

No usa credenciales implícitas, emuladores ni el proyecto de producción. Las claves y contraseñas se leen de archivos privados con permisos `0600`, nunca se imprimen. Las contraseñas generadas se guardan fuera del repositorio. No reinicia contraseñas, cambia usuarios existentes ni marca correos como verificados.

El propietario **verificado** ya recibe el rol administrador por su dirección exacta en `isStaffIdentity`; no requiere un custom claim. El alias sigue siendo cliente. Un claim `admin:true` en el alias se rechaza. La cuenta del servidor necesita lectura de Firebase Authentication y acceso a Firestore; no necesita permisos para crear usuarios para los pasos normales.

## Lectura de Auth y Firestore

```sh
node --import tsx scripts/chat-test-bootstrap.ts \
  --service-account-file /ruta/privada/firebase-server.json
```

Comprueba los dos usuarios actuales, verificación, roles, lectura del perfil cliente y una consulta de una conversación como máximo. No crea documentos, usuarios, correos ni encargos. Un código de salida `2` significa que faltan usuarios o su verificación.

## Perfil mínimo, sin encargo

Este paso realiza una escritura explícita en TEST:

```sh
node --import tsx scripts/chat-test-bootstrap.ts \
  --service-account-file /ruta/privada/firebase-server.json \
  --seed-profile
```

Solo crea `kraken_dashboard_profiles/{uidCliente}` si ese usuario ya está verificado. Campos: `id`, correo del alias, `name: "Cliente Kraken TEST"`, `phone: ""`, `locale: "es"`, `isTest: true`, `revision: 1`. Un perfil existente válido se conserva; otro contenido o propietario bloquea el proceso. No se necesita un encargo ni una dirección personal para iniciar la conversación.

## Probar contraseña, token y revocación

```sh
node --import tsx scripts/chat-test-bootstrap.ts \
  --service-account-file /ruta/privada/firebase-server.json \
  --credentials-file /ruta/privada/test-users.json \
  --web-config-file /ruta/firebase-web-config.json \
  --check-logins
```

Inicia sesión contra Firebase real con los dos usuarios TEST y verifica cada token con `verifyIdToken(token, true)`, audiencia del proyecto, UID y correo verificado. Los tokens permanecen en memoria. La salida solo contiene resultados y metadatos de TEST. Acepta el archivo privado generado por el script (`kraken-chat-test-logins-v1`) o el archivo de preparación `{projectId:"kraken-chat-test",users:[{email,password,uid}, ...]}` con las dos identidades exactas.

## Comprobar la aplicación conectada

Añada `--check-runtime --origin https://kpfm-chat-test-20261203.vercel.app` al comando anterior, sustituyendo `--check-logins`. Requiere que la preview TEST ya esté publicada. Comprueba la capacidad pública, los roles de ambos dashboards, ausencia de cobros habilitados y separación de conversaciones. Abrir por primera vez el chat cliente inicializa su conversación TEST vacía, la ficha privada y el registro de importación; no crea encargos ni envía mensajes o correos.

Opcionalmente `--probe-rules` comprueba mediante REST que el cliente no lee al propietario y que ninguno de los dos puede escribir mensajes directamente. Envía solo intentos sintéticos con identificadores aleatorios. Deben responder `403`; una escritura inesperadamente aceptada se elimina usando exactamente su identificador y la comprobación falla. Esta opción es una prueba de permisos explícita, no una comprobación de solo lectura.

## Crear usuarios ausentes, solo con credencial de preparación

`--provision-users --credentials-file /ruta/privada/test-logins.json` permite crear únicamente las dos identidades conocidas si faltan. La cuenta restringida del servidor no tiene por qué poder hacerlo: puede usarse Firebase Console o una credencial separada de preparación con ese permiso. No amplíe la cuenta del servidor para este propósito. Los usuarios nuevos se crean **sin verificar**, reciben contraseñas aleatorias guardadas en el archivo privado y necesitan la verificación real de su buzón antes de continuar. Este modo nunca sobrescribe la contraseña de un usuario existente.

## Evidencia real del 03.12.2026

Con la cuenta restringida de `kraken-chat-test`, la consulta de Auth y la lectura/consulta de Firestore funcionaron. Ambos usuarios existentes estaban verificados; el propietario resolvió como administrador y el alias como cliente. Se creó únicamente el perfil mínimo del alias con autorización. La prueba real de contraseña funcionó para ambos; los tokens pasaron la comprobación de revocación, UID, audiencia y correo verificado. No se crearon usuarios, encargos ni correos en esos pasos. La prueba completa de la aplicación depende de que la preview TEST esté disponible.
