# Publicación y prueba conectada del chat TEST

Destino único: proyecto Vercel `prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q`, equipo
`team_NvhPwM0IU7X4L2PUBlh5kRYX`, alias Preview
`https://kpfm-chat-test-20261203.vercel.app`, Firebase Spark `kraken-chat-test`.
El chat se despliega únicamente como Preview del proyecto TEST. No se despliega
en `kpfm` ni se cambia su protección. La única excepción es el arranque estático
e inerte del proyecto TEST vacío, descrito más abajo; no contiene el chat.

## Configuración y build

Guardar la configuración TEST completa de los dos documentos de conexión en un
archivo privado fuera del repositorio, con permisos 600. Las variables públicas
Firebase son las cuatro `VITE_KRAKEN_CHAT_TEST_*`; ninguna clave privada debe
llevar ese prefijo. Las variables de servidor se añaden exclusivamente al entorno
Preview del nuevo proyecto. No copiar las variables del proyecto de producción.

El servidor Preview requiere exactamente esta variable, también presente en el
archivo privado que valida el preflight:

```dotenv
NODE_OPTIONS=--experimental-require-module
```

Vercel desactiva por defecto `require()` de módulos ESM. La dependencia actual
`firebase-admin/auth` → `jwks-rsa` → `jose` lo necesita; sin esta opción puede
fallar el acceso a Auth aunque la importación local funcione. Es configuración
del runtime, sin prefijo `VITE_` y sin opciones adicionales. El wrapper local de
build no hereda `NODE_OPTIONS` ni lo incorpora al caché público. Cambiar esta
variable en Preview requiere un nuevo despliegue del mismo artefacto, sin volver
a compilar el frontend ni modificar el proyecto `kpfm`.
[Requisito oficial de Vercel](https://vercel.com/docs/functions/runtimes/node-js/advanced-node-configuration#experimental-nodejs-require-of-es-module).

Comprobar sin peticiones a proveedores:

```sh
node --import tsx scripts/chat-connected-test-preflight.mjs --env-file /RUTA/PRIVADA/chat-test.env
```

Preparar y verificar el artefacto local con el helper existente:

```sh
node --import tsx scripts/chat-connected-test-preflight.mjs --env-file /RUTA/PRIVADA/chat-test.env --build --cli /RUTA/AL/EJECUTABLE/vercel
```

El wrapper fija el proyecto TEST mediante opción y variables, pasa al build sólo
la configuración pública y un entorno del sistema limitado, usa temporalmente
`.vercel/.env.preview.local` y lo restaura al terminar. Comprueba que el enlace
local `.vercel/project.json` no cambió. Rechaza archivos `.env` reales en la raíz.
Usa una copia temporal de `vercel.json` en el mismo directorio, con instalación
desactivada, `crons: []` y `regions: ["fra1"]`; la configuración del repositorio tiene prioridad sobre
el ajuste remoto y de otro modo ejecutaría `npm ci`, borrando las dependencias
compartidas. Se exige que las dependencias revisadas estén ya instaladas y se
comprueba que su enlace no cambie. La copia temporal se borra incluso si falla
el build, y se verifica que el `vercel.json` original siga intacto.
El script prepara el build; no publica, crea alias ni modifica proveedores.
Si falla, publica sólo el nombre de error, un código y la etapa permitidos;
nunca el mensaje, stack, rutas, valores esperados/reales ni configuración. Por
ejemplo, `ENOSPC` en `output-prepare-and-verify` indica falta de espacio al
preparar el CDN después de completar Vercel. No requiere reconstruir el código:
tras liberar espacio desechable, repetir `prepare-vercel-output`, verificar y
materializar las dependencias antes de subir el artefacto.

## Primer despliegue de un proyecto TEST vacío

El CLI utilizado el 03.12.2026 rechazó un primer despliegue Preview: exige que
el primer despliegue del proyecto tenga la etiqueta Production. No se debe
resolver publicando el chat como Production ni cambiando la etiqueta del build
Preview. El servidor TEST rechaza correctamente ese entorno.

Para inicializar exclusivamente el proyecto TEST nuevo, preparar una carpeta
temporal pequeña **fuera del repositorio y de todos los worktrees** con sólo:

```text
.vercel/output/config.json
.vercel/output/static/index.html
.vercel/output/static/robots.txt
```

`config.json` usa Build Output API 3 y puede contener:

```json
{"version":3,"crons":[],"routes":[{"src":"/(.*)","headers":{"X-Robots-Tag":"noindex, nofollow","Cache-Control":"no-store"},"continue":true},{"handle":"filesystem"}]}
```

El HTML muestra únicamente «Kraken chat TEST · Initialising» con un meta robots
`noindex, nofollow`; `robots.txt` contiene `User-agent: *` y `Disallow: /`.
No copiar `builds.json` del chat: su target Preview no coincide con este arranque.
No incluir funciones, middleware, código de la app, `.env`, claves ni recursos
del cliente. El entorno Production del nuevo proyecto permanece sin las
variables privadas de Preview. Comprobar que el nuevo proyecto no tiene asociado
el dominio `krakenpfm.ch`.

Tras revisar esos tres archivos, ejecutar únicamente desde esa carpeta aislada:

```sh
vercel deploy --cwd CARPETA_TEMPORAL_AISLADA --prebuilt --environment production --project prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q --scope antonionadre2-5701s-projects --yes
```

La etiqueta Production pertenece sólo al placeholder del nuevo proyecto TEST.
No ejecutar este comando desde el worktree del chat ni reemplazar su artefacto
verificado. Este paso se realiza una sola vez; a continuación, publicar el chat
como Preview y mover su alias a ese Preview. No promover el chat a Production.

[Formato oficial de artefactos estáticos](https://vercel.com/docs/build-output-api/primitives)
y [configuración de Build Output API](https://vercel.com/docs/build-output-api/configuration).

## Publicar el chat como Preview

Tras revisar el artefacto real y haber completado el arranque anterior si el
proyecto estaba vacío, ejecutar desde el worktree del chat con el mismo CLI:

Antes de subirlo, materializar la clausura de dependencias del servidor. El
builder puede emitir sólo un mapa `node_modules: node_modules`, que no incluye
las dependencias en la función y falla con módulos ausentes en Vercel. No mover
ni subir el `node_modules` completo del worktree. El wrapper TEST reutiliza el
trazador oficial ya instalado, clona sólo los archivos necesarios, valida SHA256
y elimina ese mapa redundante conservando las plantillas compiladas. Su prueba
importa el `server.js` real con resolución confinada a la función, importa los
SDK de Firebase/Svix y comprueba `/api/health` localmente sin credenciales.

```sh
node scripts/chat-connected-test-runtime.mjs --test-project prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q --nft /RUTA/EXISTENTE/@vercel/nft/out/index.js --apply
```

Sin `--apply` sólo traza y calcula el tamaño; no copia archivos. No instala el
trazador ni dependencias nuevas. Se rechazan artefactos Production, cron e
inline environment. Tras cada nuevo build, repetir esta preparación y prueba.

```sh
vercel deploy --prebuilt --environment preview --regions fra1 --project prj_O4ZTmnAg5Sg9NauMyYLsJiLTTc9Q --scope antonionadre2-5701s-projects
vercel alias set URL_DEL_DESPLIEGUE kpfm-chat-test-20261203.vercel.app --scope antonionadre2-5701s-projects
```

La región TEST es Frankfurt (`fra1`), próxima a la base Firestore de Zúrich
(`europe-west6`). El despliegue inicial estaba en `iad1`; sus cabeceras mostraban
entrada `fra1` y ejecución `iad1`, añadiendo distancia entre servidor y datos.
Vercel permite seleccionar una única región en Hobby sin cambiar de plan. El
indicador `--regions fra1` afecta sólo a este despliegue explícito del proyecto
TEST; la copia temporal conserva esa región en futuros builds sin modificar
`vercel.json` ni el enlace al proyecto original. Comprobar los `regions` del
despliegue y las cabeceras después de publicarlo, y medir de nuevo la ida/vuelta
real: la proximidad geográfica por sí sola no acredita el objetivo de dos segundos.
[Regiones en Hobby](https://vercel.com/docs/project-configuration/vercel-json#regions)
y [opción oficial del CLI](https://vercel.com/docs/cli/deploy#regions).

El proyecto debe tener framework Express, build `npm run build:vercel` y Node
24.x. El pipeline de fuentes normal está bloqueado por el antecedente de bundles
CSS/JS omitidos; conservar `make-vercel-prebuilt` y su verificación. No ejecutar
`vercel pull` en este worktree vinculado al proyecto original. Para descargar sólo
variables, usar `vercel env pull RUTA --environment preview --project ID_TEST`.
Las variables Sensitive pueden descargarse redactadas y no sirven como valores
del build; suministrar la configuración pública real mediante el archivo TEST.

## Navegador con Firebase real

El proyecto no incluye Playwright. Se reutiliza el Chrome aislado por CDP de las
regresiones existentes, sin instalar librerías ni acceder al perfil personal.
Antes de ejecutarlo: activar Email/Password en Firebase TEST, crear y verificar
las dos cuentas TEST, autorizar el hostname del alias y publicar las reglas TEST.
El servidor necesita una cuenta de servicio del proyecto TEST con acceso a sus
datos Firestore y lectura de usuarios Auth. No hace falta Storage en esta fase.

Cargar de forma privada las contraseñas TEST en el proceso y estas variables:

```dotenv
KRAKEN_CHAT_CONNECTED_BROWSER_TEST=true
KRAKEN_CHAT_CONNECTED_ACK_WRITES=kraken-chat-test
KRAKEN_CHAT_TEST_ORIGIN=https://kpfm-chat-test-20261203.vercel.app
KRAKEN_CHAT_TEST_OWNER_PASSWORD=<contraseña sólo TEST>
KRAKEN_CHAT_TEST_CUSTOMER_PASSWORD=<contraseña sólo TEST>
KRAKEN_CHAT_TEST_EVIDENCE=<directorio local fuera del sitio público>
```

```sh
node tests/chat-connected-cloud.browser.mjs --check-config
node tests/chat-connected-cloud.browser.mjs
```

No introducir contraseñas en argumentos ni publicarlas en capturas. El script
hace login real con las dos cuentas aprobadas; captura los tokens sólo en memoria
desde la respuesta Firebase. Comprueba mensajes en ambas direcciones, lectura,
denegación de otra conversación y vistas a 375/1280 px. Escribe mensajes TEST y
auditoría en Firestore. Desactiva los avisos del cliente y deja esa preferencia
desactivada; marca el texto como leído al terminar para que una prueba de correo
posterior no envíe avisos por estos mensajes. No registra tokens ni contraseñas,
no hace capturas del formulario de acceso, no llama a mantenimiento ni envía
correo directamente. No ejecutar un worker de correo simultáneo a esta prueba.

La fila del dueño se selecciona por `Kraken TEST Customer` y se exige su badge
real de no leído; no se busca el último texto, que fuera de horario puede ser
la respuesta automática. El mensaje del cliente se comprueba dentro del chat.

Cada subpaso del login y cada ida/vuelta emite `chatTestProgress` con una etapa
de una lista cerrada. Un fallo emite `chatTestFailed` con sólo etapa y categoría;
un timeout de condición se identifica sin mostrar su selector, expresión, mensaje
de error, stack, credenciales ni respuestas privadas. La etapa que falló se
conserva aunque después se ejecute la limpieza. Ambos navegadores se limpian
también si sólo uno llegó a arrancar. El comando standalone tiene una salida
acotada tras finalizar la limpieza para que sockets CDP residuales no mantengan
un test ya concluido abierto; no afecta al Chrome personal.

La entrega/respuesta de correo real y el retraso de diez minutos requieren su
prueba separada, habilitando de nuevo la preferencia cuando corresponda. El cron
diario de Vercel Hobby no resuelve diez minutos y no se ejecuta en Preview.

## Pruebas locales de los guardas

```sh
node --import tsx --test tests/chat-connected-deployment.test.mjs
```

Estas pruebas no se conectan a servicios. Las credenciales sintéticas de los
fixtures sólo prueban los rechazos y el filtrado de configuración pública.
