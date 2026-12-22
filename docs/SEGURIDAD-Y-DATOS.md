# Seguridad y datos de Dinovance Gym

Estado real del código de la rama `feat/ux-optimizacion`. Cada afirmación remite a un archivo del repositorio
(sin números de línea, que cambian). Convención: **[Verificado]** = leído en el código o cubierto por una
prueba; **[No verificado]** = depende del panel de Supabase de producción, de Android o de algo que no se
ejecutó al escribir este documento. Lo que no tiene marca es lectura directa del código.

## 1. Resumen y modelo de amenazas

App de entrenamiento para dos personas (el dueño y su pareja) con datos de salud (perfil, lesiones, medidas,
molestias durante el entrenamiento). Piezas: PWA y APK de Android (el mismo código Ionic/Angular), Supabase
(Auth, Postgres, Storage) y Cloudflare Workers Static Assets (solo archivos estáticos, sin código de servidor).

**La frontera de seguridad real es la base de datos**: el navegador habla directo con Supabase usando la clave
`anon` (pública por diseño). Los guards de ruta (`src/app/core/guards.ts`) son experiencia de uso, no control de acceso.

| Amenaza | Control principal | Dónde |
|---|---|---|
| Una persona lee o modifica datos de la otra | RLS + RPC `SECURITY DEFINER` con `auth.uid()` | `supabase/schema.sql`, `supabase/migrations/` |
| Robo de la sesión por XSS | CSP `script-src 'self'`, sin `innerHTML` ni `bypassSecurityTrust*` en `src/app` | `src/_headers` |
| Teléfono perdido o compartido | Sesión de la APK cifrada con Keystore; limpieza local al cerrar sesión o cambiar de persona | `SecureStorePlugin.java`, `auth.service.ts` |
| Enlace de recuperación ajeno | Flujo PKCE (`?code=` de un solo uso) | `secure-session-storage.ts` |
| Intentos abusivos (fuerza bruta, spam de correos) | Límites de Supabase Auth (configurar en producción) | sección 5 |
| Fuga por copias de seguridad del teléfono | `allowBackup="false"` + reglas de exclusión | `AndroidManifest.xml`, `res/xml/` |
| Entrada maliciosa o corrupta | Validación en la base (CHECK, RPC) además del cliente | sección 7 |

Fuera de alcance: un atacante con acceso root al teléfono desbloqueado, o con control del panel de Supabase/Cloudflare/GitHub del dueño.

## 2. Sesión

### 2.1 PWA (navegador)

- Cliente: `supabase-js` con `flowType: 'pkce'`, `autoRefreshToken: true`, `persistSession: true`,
  `detectSessionInUrl: true` (`src/app/core/secure-session-storage.ts`, función `buildAuthOptions`).
- **Dónde vive la sesión**: `localStorage` del navegador, clave `sb-<proyecto>-auth-token` (comportamiento por
  defecto de `supabase-js`). Contiene el token de acceso y el de refresco, **legibles por cualquier script que
  corra en el origen**.
- Riesgo: un XSS podría robar la sesión. Mitigaciones activas: `script-src 'self'` sin `unsafe-inline` ni
  `unsafe-eval`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` (`src/_headers`); ninguna
  plantilla usa `innerHTML` ni `bypassSecurityTrust*` (búsqueda en `src/app`, sin coincidencias fuera de pruebas).
  Los resultados de PubMed y los nombres de ejercicio se muestran como texto.
- **DP-01 (decisión pendiente): cookie HttpOnly mediante un Worker.** Mover la sesión a una cookie
  `HttpOnly; Secure; SameSite` eliminaría el robo de tokens por XSS, pero exige código de servidor (hoy no
  existe: `wrangler.jsonc` solo sirve estáticos), un proxy hacia Supabase, protección CSRF y nuevas
  superficies de ataque. En `AuthService.signOut` hay una nota de esa "Etapa 1". Mientras no se decida, el
  riesgo se acepta con las mitigaciones de CSP y la ausencia de HTML inyectado (ver sección 11).
- Pendiente de endurecimiento CSP: `style-src` conserva `'unsafe-inline'` (Ionic/Angular inyectan estilos) y
  `connect-src` permite el dominio del proyecto de Supabase, PubMed y `raw.githubusercontent.com`. No se
  permite ningún otro destino.

### 2.2 APK (Android)

- La sesión se guarda en el plugin nativo `SecureStore` (`android/app/src/main/java/cl/dinovance/gym/SecureStorePlugin.java`):
  - AES-256-GCM, clave **no exportable** del `AndroidKeyStore` (alias `dinovance_secure_store_v1`).
  - IV aleatorio por escritura; el AAD de cada entrada es `<alias>:<clave>` (una entrada copiada a otra clave no descifra).
  - `SharedPreferences` privadas; solo claves con prefijo `sb-`, valores de hasta 16 KB.
  - Sin autenticación biométrica ni de pantalla: el refresco de token debe poder correr en segundo plano.
- `getItem` solo borra la entrada ante un fallo de descifrado DEFINITIVO (`AEADBadTagException`/`BadPaddingException`, datos con formato inesperado, entrada sin clave, clave invalidada; ver `definitiveDecryptFailure`). Ante un fallo transitorio del Keystore (`KeyStoreException`, `ProviderException`, etc.) rechaza la llamada sin borrar nada, para que se reintente y no cierre la sesión (H-9). Prueba JUnit: `android/app/src/test/java/cl/dinovance/gym/SecureStoreDecryptFailureTest.java` (`cd android && ./gradlew :app:testDebugUnitTest`). El comportamiento real del Keystore no está probado en dispositivo.
- No hay respaldo en `localStorage` para la sesión: si el plugin falla, `getItem` devuelve `null` y la app pide iniciar sesión. Nunca se registra un valor.
- En la APK `detectSessionInUrl` es `false`: el enlace de recuperación de contraseña no se procesa dentro de la app, se abre en el navegador.
- PKCE es solo web, por diseño: el verificador PKCE se guarda en el almacenamiento de la app que pidió el enlace. En la APK ese almacenamiento es el cifrado por Keystore, que el navegador no puede leer, así que un enlace abierto fuera de la app no podría canjearse allí. Por eso la recuperación de la APK termina en la PWA (`publicAppUrl`) y no dentro de la APK.
- Sin copias de seguridad: `android:allowBackup="false"` y reglas que excluyen `sharedpref`, `database` y `file`
  tanto de la copia en la nube como de la transferencia entre dispositivos (`res/xml/data_extraction_rules.xml`, `backup_rules.xml`).

| Situación | Qué pasa | Estado |
|---|---|---|
| El sistema mata el proceso | La sesión se lee del almacén cifrado al reabrir; no pide login | [No verificado en dispositivo] |
| Cerrar sesión | Se borra la sesión local primero (sin red), luego se intenta revocar en servidor (`scope: 'local'`). Se borra la entrada `sb-…`; la clave del Keystore se conserva | Código verificado; sin prueba en dispositivo |
| Cambiar de persona en el mismo teléfono | `apply()` detecta otro `uid` y borra datos locales de la anterior (rechazados, caché, borradores). Los pendientes de la otra persona se conservan ligados a su `uid` y solo los envía ella | Verificado en `auth.service.ts` y sus pruebas |
| Reinstalar la APK | Sin backup, las `SharedPreferences` y la clave del Keystore se pierden: toca iniciar sesión de nuevo y se pierde la cola pendiente | [No verificado: comportamiento estándar de Android] |
| Se pierde o invalida la clave (cambio de bloqueo, restauración) | El descifrado falla: se borra la entrada y se devuelve `null` (re-login). Solo `KeyPermanentlyInvalidatedException`, `UnrecoverableKeyException` e `InvalidKeyException` destruyen y regeneran la clave | Código verificado |
| Falla un `removeItem` | El plugin usa `commit()`; si falla borra todo el archivo de preferencias del plugin y, si aun así falla, rechaza la llamada. El adaptador TS reintenta una vez; si sigue fallando deja un `console.error` sin datos, **no devuelve la sesión** en las lecturas siguientes y reintenta el borrado en cada lectura (R-04 resuelto) | Código y pruebas unitarias del adaptador verificados; sin prueba en dispositivo |
| Falla un `setItem` | El plugin usa `commit()` y rechaza si falla; solo una clave perdida o invalidada se regenera, cualquier otro fallo no toca la sesión ya guardada | Código verificado |

### 2.3 Cierre de sesión y limpieza local

`AuthService.signOut()` (`src/app/core/auth.service.ts`):

1. Local e inmediato: borra los rechazados de esa persona, pone `session = null`, ejecuta `localStore.clearUserData()` y reinicia el catálogo.
2. Revocación en el servidor (`signOut({ scope: 'local' })`), solo si hay red; devuelve `revokedOnServer`.

`clearUserData()` (`src/app/core/local-store.ts`) borra **todo** lo que tiene prefijo `avanza.` (borradores, rutina en caché, mensajes leídos, caché de PubMed) **salvo** los entrenamientos pendientes (`pending-workouts.<uid>`). Se ejecuta en el cierre de sesión **explícito** (`signOut()`) y cuando entra **otra** persona (`apply()`). Un `SIGNED_OUT` involuntario (refresco fallido, sesión revocada o caducada) **no** borra nada local: solo vacía el catálogo en memoria; borradores, cola y rechazados van por `uid` y se recuperan si vuelve a entrar la misma persona (R-06 resuelto; prueba de regresión E0-A5 en `session-data.spec.ts`). El borrado de cuenta además elimina la cola pendiente y `session-owner` (`account.service.ts`).

**Importante**: la cola pendiente sobrevive al cierre de sesión a propósito (para no perder entrenamientos hechos sin red), pero contiene datos de salud (ver sección 6).

## 3. Tokens

| Tema | Estado real |
|---|---|
| Duración del token de acceso (JWT) | Local: `jwt_expiry = 3600` (1 h) en `supabase/config.toml`. **Producción: [No verificado]** (panel Supabase > Auth > Sessions) |
| Renovación | Automática (`autoRefreshToken: true`); `token_refresh = 150` por hora y por IP en local |
| Rotación del refresh token | Local: `enable_refresh_token_rotation = true`, `refresh_token_reuse_interval = 10` s. **Producción: [No verificado]** |
| Vida del refresh token | Sin expiración por defecto; límite por inactividad o duración máxima requiere plan Pro. **[No verificado]** |
| Revocación al cambiar contraseña | `updatePassword` llama a `signOut({ scope: 'others' })`: cierra las demás sesiones y mantiene la actual. Si no hay red, la contraseña ya cambió y las otras sesiones **siguen vivas hasta que expire su token de acceso y falle su refresco** (R-05) |
| `secure_password_change` | Local: `true` (exige sesión reciente para cambiar la contraseña). Producción: [No verificado] |
| Cierre en el servidor | `scope: 'local'` revoca solo esta sesión; otras quedan |

**Qué pasa si el token expira en pleno entrenamiento o sin red** (`src/app/core/workout.service.ts`):

- Un `401` se clasifica como fallo transitorio (`isTransientFailure`): el entrenamiento se **encola** con motivo `session_expired`, no se pierde.
- Sin red (estado 0), 408, 429 y 5xx también se encolan. Errores de validación (`22xxx`), integridad (`23xxx`) o permiso (`42501`) se rechazan definitivamente: el entrenamiento sale de la cola y queda una cabecera en `rejected` (30 días).
- Cada entrenamiento lleva `client_id` y `log_workout` es idempotente: reenviar no duplica.
- El vaciado automático ocurre al volver la red, al volver a primer plano y al reanudar la APK (`resume`).
- Si el refresco falla por completo (refresh token revocado o inválido), supabase-js emite `SIGNED_OUT`: **los borradores, incluido el entrenamiento en curso (`draft.<uid>.session.<dayId>`), y la cola se conservan** y se recuperan al volver a entrar la misma persona; si entra otra, se limpian (R-06 resuelto).

## 4. Permisos

### 4.1 Base de datos (RLS y funciones)

- Todas las tablas con datos personales tienen RLS. La app solo escribe por RPC `SECURITY DEFINER` con `set search_path = ''` y `auth.uid()` (`log_workout`, `import_my_workouts` [`security invoker`], `create_own_exercise`, `delete_my_account`, etc.). A `anon` y `public` se les revoca `EXECUTE`; solo `authenticated` lo conserva.
- `authenticated` solo lee catálogos; el historial (`audit_log`) y el registro de migraciones no se escriben por la API (pruebas E0-S10 en `supabase/tests/security.sql`). No hay `TRUNCATE`/`INSERT` de `anon`.
- **Ejercicios** (`024_own_exercises.sql`): lectura = catálogo global + propios + los `pareja` de la pareja aceptada. Escritura solo por RPC. Un ejercicio propio nunca alimenta el generador (`review_status = 'pendiente_revision'`, restricción `exercises_own_check`).
- Aislamiento entre personas probado en `supabase/tests/isolation.sql`, `security.sql`, `own_exercises.sql` y `account_limits.sql`. **No se ejecutaron al escribir este documento**; se ejecutan con `scripts/test-db.sh`.

### 4.2 Pareja

- El vínculo vive en `partner_links`; la persona invitada acepta o rechaza (`respond_partner`). Quien invita **no** ve a quién invitó mientras esté pendiente (`my_partner()` oculta nombre e id; la lectura directa de la tabla excluye `partner_id`).
- `invite_partner` devuelve un UUID aleatorio también cuando el correo no existe, **no está confirmado**, ya está vinculado o ya recibió 5 invitaciones pendientes: no permite enumerar cuentas ni vincularse con un correo ajeno sin confirmar (`email_confirmed_at`, migración `028`). Las invitaciones pendientes **caducan a los 7 días** (las caducadas se ignoran y se borran al invitar, responder o consultar); cada persona puede tener **1 pendiente enviada**, y la invitación de un tercero no impide invitar al mismo destino. Al aceptar una invitación se borran las demás pendientes de ambas personas. `my_partner()` devuelve primero el vínculo aceptado y luego las invitaciones recibidas, la más nueva primero (la pantalla muestra la primera; al rechazarla aparece la siguiente). **Límite real de la verificación de correo**: con `enable_confirmations = false` Supabase Auth marca el correo como confirmado al registrarse, así que la comprobación solo protege de verdad si la confirmación de correo está activada (decisión de configuración del dueño, R-02).
- **Lo que ve la pareja**, solo con vínculo aceptado **y** `*_shares_stats = true` por parte de la otra persona (`set_partner_sharing`): un resumen semanal (`partner_weekly_summary`): sesiones, minutos, series efectivas por semana y series por músculo. **No ve** perfil de salud, lesiones, medidas, molestias, notas ni mensajes.
- Se comparte además por decisión explícita: una rutina (`share_routine_with_partner` crea una oferta con copia; la otra persona la acepta con `accept_routine_share`) y ejercicios propios con visibilidad `pareja`.
- Al retirar el permiso o romper el vínculo, el resumen deja de estar disponible (`available: false`, motivos `sin_vinculo` / `no_comparte`). Lo ya copiado (rutina aceptada) queda como copia de la otra persona.

### 4.3 Storage

Bucket `exercise-images`, **privado**, 1 MiB por archivo, solo `image/webp` y `image/jpeg` (`supabase/config.toml` y `024_own_exercises.sql`).

| Operación | Política |
|---|---|
| Leer | La dueña (prefijo `<uid>/`) o la pareja si el ejercicio es `pareja` y la ruta está en sus `images` |
| Subir | Solo en `<uid>/` y con nombre `^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$` |
| Actualizar | Sin política (el cliente sube con `upsert: false`) |
| Borrar | Solo en la carpeta propia |
| Subir (cuota) | Máximo **600 objetos por carpeta** (3 fotos x 200 ejercicios propios), contados por `own_exercise_image_count()` en la política de INSERT (`028`; si Storage está habilitado, `storage.objects` no se puede consultar desde su propia política sin función `SECURITY DEFINER`) |

Lo que **no** se puede hacer desde SQL: una cuota en bytes por persona (solo el límite de 1 MiB por archivo del bucket; en el peor caso 600 MiB por persona) y borrar objetos huérfanos (si falla a mitad de una subida, limpiar a mano en el panel de Storage; `storage.delete` solo existe por la API).

El cliente reduce y recomprime la foto a WebP/JPEG (lado máx. 1280 px, 1 MiB; `src/app/core/own-exercises/image-processing.ts`), pide URL firmadas de 10 min y las descarga como `blob:`. Máximo 3 fotos por ejercicio (CHECK y RPC). Si Storage no está habilitado en producción, la migración 024 avisa y omite el bucket.

### 4.4 Android

- **Entrenamiento en segundo plano (`WorkoutForegroundService`, `src/app/core/background/`).** Permisos añadidos y para qué: `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_SPECIAL_USE` (servicio en primer plano de tipo `specialUse`, subtipo "temporizador de descanso de entrenamiento activo"; `health` exige permisos de sensores y `shortService` se corta a los 3 min), `POST_NOTIFICATIONS` (Android 13+, se pide con `@capacitor/local-notifications` solo al empezar a entrenar y tras una explicación; si se niega no se vuelve a preguntar) y `WAKE_LOCK` (WakeLock parcial con tiempo límite, solo durante un descanso, para que el aviso de fin suene con la pantalla apagada sin pedir `SCHEDULE_EXACT_ALARM`). El plugin oficial declara además `SCHEDULE_EXACT_ALARM` y `RECEIVE_BOOT_COMPLETED`; el manifiesto de la app los quita con `tools:node="remove"` (no se programan alarmas con el plugin). El servicio es `exported="false"`, vive solo mientras hay un entrenamiento (se detiene con `stop()`, al cerrar sesión y en `onTaskRemoved`; `START_NOT_STICKY`). La notificación solo dice "Descanso" + cuenta regresiva nativa o "Entrenando" + nombre corto del ejercicio, con visibilidad pública en pantalla de bloqueo: nunca cargas, lesiones ni datos de salud. Canales: `dg_workout_ongoing` (silencioso) y `dg_rest_done` (alta prioridad, sonido y vibración).
- **PWA.** Sin permisos nuevos de manifiesto. `Screen Wake Lock` mientras se entrena (se re-adquiere al volver visible) y, con permiso de notificaciones y la página oculta durante un descanso, una notificación `Descanso · Termina a las HH:MM` desde el service worker (sin push ni servidor; el aviso sonoro de fin NO es posible en web). Se cierra al volver a la app. En iOS sin instalar no hay `Notification`: degrada sin errores. La CSP no cambia.
- **Almacenamiento.** La única preferencia nueva en `localStorage` es `dg-presence-perm` (`granted` | `denied`): si la persona aceptó o negó las notificaciones, para no insistir. No contiene datos personales ni de salud. En modo invitado se puede evitar con `ensurePermissions({ remember: false })` (queda solo en memoria).
- Permisos: `INTERNET` (declarado en `AndroidManifest.xml`) y `VIBRATE` (lo añade el plugin de vibración, `@capacitor/haptics`, al compilar). Las librerías de androidx añaden el permiso interno `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` y el receptor `ProfileInstallReceiver`, ambos estándar de androidx. Sin `CAMERA`, sin almacenamiento, sin ubicación. [Lista fusionada según el manifiesto generado por Gradle; reverifícala con `aapt dump permissions` sobre la APK compilada.]
- `FileProvider` con `exported="false"` y una sola ruta (`external-files-path` `Pictures/`, privada de la app) para la foto de cámara del WebView (`res/xml/file_paths.xml`).
- Única actividad exportada: `MainActivity` (launcher). `launchMode="singleTask"`. Sin esquemas de enlace propios (`intent-filter` solo MAIN/LAUNCHER).
- `res/xml/config.xml` ya no tiene `<access origin="*" />`. El archivo está en `.gitignore` y lo regenera `cap sync`, por eso se controla con `cordova: { accessOrigins: [] }` en `capacitor.config.ts`. Capacitor solo lo lee (ConfigXmlParser de Cordova) para preferencias y plugins Cordova, y no hay ninguno; su lista de navegación es `server.allowNavigation` en `capacitor.config.ts`. Compila (R-08 resuelto).
- El plugin `SecureStore` expone solo `getItem/setItem/removeItem` con validación de clave y tamaño.

**Firma de la APK oficial (release)**
- La firma se configura en `android/keystore.properties` (ignorado por git; plantilla `keystore.properties.example`) o con las variables `DINOVANCE_KEYSTORE_FILE`, `DINOVANCE_KEYSTORE_PASSWORD`, `DINOVANCE_KEY_ALIAS`, `DINOVANCE_KEY_PASSWORD`. Si falta, `assembleRelease` falla; no se firma con la clave de depuración.
- Crear la clave una sola vez, fuera del repo: `mkdir -p ~/.dinovance && chmod 700 ~/.dinovance && keytool -genkeypair -v -keystore ~/.dinovance/dinovance-release.jks -alias dinovance -keyalg RSA -keysize 4096 -validity 10000 && chmod 600 ~/.dinovance/dinovance-release.jks`.
- La clave y sus contraseñas nunca van al repo. Respaldarlas cifradas fuera del PC: si se pierden no se pueden publicar actualizaciones (habría que desinstalar y reinstalar).
- Compilar con `npm run android:release`; el APK queda en `android/app/build/outputs/apk/release/app-release.apk`.
- Migrar de la APK de depuración a la firmada exige desinstalar la de depuración una vez (firmas distintas). Antes, sincronizar los entrenamientos pendientes; los datos en la nube no se tocan.

### 4.5 Cabeceras y CSP (`src/_headers`)

`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS 1 año con `includeSubDomains`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` con cámara, micrófono, geolocalización, pagos y USB denegados, y CSP: `default-src 'self'`, `script-src 'self'`, `img-src 'self' data: blob: https://raw.githubusercontent.com`, `worker-src 'self'`, `form-action 'self'`, `upgrade-insecure-requests`. `deploy.yml` verifica algunas cabeceras tras publicar [no se revisó su cobertura completa].

**CSP en la APK.** Las cabeceras de `src/_headers` solo existen en Cloudflare; el WebView de Capacitor sirve los archivos sin cabeceras. Por eso `src/index.html` lleva una etiqueta `<meta http-equiv="Content-Security-Policy">` con la misma política, sin `frame-ancestors` ni `upgrade-insecure-requests` (una meta no los admite o rompería el WebView) y sin orígenes de desarrollo. `npm start` usa `src/index.local.html`, idéntico salvo por el Supabase local. `src/index-csp.spec.ts` comprueba que las dos metas coinciden con `src/_headers` y que no se desvían. Si cambias el Supabase de producción, actualiza ambos sitios.

Nota: `Permissions-Policy: camera=()` aplica a la PWA; la captura (`<input capture>`) no usa `getUserMedia`, por lo que sigue funcionando. [No verificado en navegador móvil].

### 4.6 Modo invitado y registro abierto (migración 032)

- **Lectura sin cuenta.** `anon` no tiene privilegios de tabla; solo `EXECUTE` en cinco funciones `SECURITY DEFINER` (`search_path = ''`, columnas explícitas, solo lectura, paginadas con tope): `guest_catalog_exercises` (1-300 filas; solo ejercicios `verificado` y sin dueño, con sus músculos), `guest_catalog_contraindications` (1-1000), `guest_area_muscles`, `guest_list_publications` (1-100) y `guest_get_publication`. De una rutina publicada solo salen `id`, `name`, `description`, `payload` (días, ejercicios y prescripción, **sin** `notes` ni `rationale` de cada ejercicio ni `objective` de cada día: `_guest_payload` quita ese texto libre; `name` y `description` sí se ven, la app avisa al publicar), `require_effort` y `published_at`: **nunca** alias, ficha del creador (`creator_snapshot`), `owner_id` ni `routine_id`. Las plantillas de la app viven en el código del cliente. Authenticated no tiene `EXECUTE` en estas funciones y sigue usando `list_routine_publications` etc.
- **Tope de cuentas nuevas por día (hora de Chile, `America/Santiago`; migración 033, antes UTC).** Trigger `signup_cap` BEFORE INSERT en `auth.users` (se aplica con las migraciones, no depende del panel). Valor: `update public.app_limits set value = N where key = 'signups_per_day'` (por defecto 20; `0` cierra el registro). Contador atómico en `public.signup_counters` (borrar cuentas no devuelve cupo). Al superarlo el INSERT falla con `DG020` («Límite diario de cuentas nuevas alcanzado»), pero GoTrue lo traduce a **HTTP 500 `unexpected_failure`, «Database error saving new user»** (verificado contra el Auth local). El cliente debe tratar ese error del registro como «registro no disponible hoy, inténtalo mañana». Alternativa con mensaje limpio: Auth Hook «Before User Created» (Dashboard > Authentication > Hooks) apuntando a una función Postgres; no se eligió porque exige un paso manual que, si se olvida, deja el registro sin tope.
- **Configuración.** `supabase/config.toml` deja `enable_signup = true` y `enable_confirmations = true`. En producción el dueño debe comprobar en el panel (Authentication > Providers > Email) que **Confirm email** esté activo, y tener SMTP propio y rate limits revisados (ver sección 10). Sin confirmación de correo, el registro abierto permite cuentas con correos ajenos.
- **Riesgo aceptado: cupo diario agotable.** Quien automatice registros puede consumir las 20 cuentas del día y bloquear altas legítimas hasta el día siguiente (hora de Chile). No hay pérdida de datos; las cuentas existentes y el modo invitado siguen funcionando. CAPTCHA queda como **decisión pendiente del dueño** (servicio externo: exige cambiar la CSP de `src/_headers`); no está implementado.
- **Consultas operativas** (SQL Editor, como dueño): `select * from public.signup_counters order by day desc limit 7;` (altas por día) y `update public.app_limits set value = N where key = 'signups_per_day';` (`0` cierra el registro).
- Probado: el trigger es `SECURITY DEFINER` (dueño `postgres`) y `supabase_auth_admin`, el rol que inserta en `auth.users`, no tiene permisos sobre las tablas del tope. La inserción como ese rol no se puede simular desde `postgres` en local; el alta real por GoTrue local se verificó a mano.
- Los topes por persona de la 028 se mantienen.

### 4.7 Modo invitado en la app (pantallas y flujo)

- **Entrada.** Al abrir la app SIN sesión se entra directo a la lista de rutinas del invitado (`/invitado`), sin pantalla de login ni preguntas: `entryGuard` (ruta vacía), `unknownRouteGuard` (`**`), `authGuard` y `guestModeGuard` activan el modo solos. Con sesión todo sigue igual (`/home`). `/login`, `/registro`, `/recuperar` y `/restablecer` siguen existiendo; login y registro ofrecen "Seguir sin cuenta", y "Tú" del invitado ofrece "Crear cuenta" (primario) y "Ya tengo cuenta". `GuestModeService` (`core/guest-mode.service.ts`) cierra cualquier sesión local antes de empezar (las funciones `guest_*` fallan con sesión) y activa el modo. Todo lo del invitado vive **solo en memoria**: respuestas del cuestionario, catálogo, publicaciones y rutina elegida. No usa `localStorage`, `sessionStorage`, IndexedDB, borradores ni la cola sin conexión; recargar la app lo devuelve a la lista de rutinas, sin respuestas. Salir, crear cuenta o iniciar sesión lo borran todo. La única preferencia que se recuerda es la apariencia clara u oscura (`dg-theme`), que no es un dato personal.
- **Cuestionario temporal** (1 pantalla, 4 bloques, solo al tocar "Empezar" en una rutina; vuelve a la rutina con su veredicto): nivel y lugar (preseleccionados), lesiones (con las zonas) y embarazo o posparto. Lesiones y embarazo NO tienen valor por defecto: hay que responderlos. Sin responder se ve la rutina sin veredicto y `guestProfiledGuard` impide entrenar. Se convierte en el mismo `HealthProfile` e `InjuryRecord` que usa un registrado y se evalúa con `exerciseAvailability` y `assessCompatibility`, el núcleo de seguridad compartido (`safety/`, `catalog/availability.ts`): no hay reglas paralelas. Los ejercicios contraindicados quedan fuera de la rutina del invitado y se avisa cuántos; los que no existen en el catálogo de invitado (por ejemplo, uno propio de quien publicó) se omiten y también se avisa.
- **Qué ve.** Pestañas Rutinas y Tú. Rutinas: las plantillas de la app y las rutinas de la comunidad, cada una con "Recomendable para ti", "Con ajustes" o "No recomendable para ti" y el motivo. No puede copiar ni publicar. Tú: glosario ("Cómo funciona"), apariencia, versión de la app y "Crear cuenta para guardar tu progreso". No existen Plan, Crear, Progreso, Informe, Evolución, Perfil, Pareja, Mis datos, Mis ejercicios ni Mensajes.
- **Rutas.** `/invitado/**` (`guestModeGuard`: exige modo invitado y sin sesión). Las rutas de cuenta siguen con `authGuard` y `onboardedGuard` como antes; si un invitado llega a una, `authGuard` lo manda a `/invitado` con el aviso "Necesitas una cuenta". Sin sesión, una dirección de cuenta o desconocida lleva al inicio del invitado. Escribir una URL a mano recarga la app y la memoria queda vacía.
- **Entrenar.** Es la misma página de entrenamiento (`workout.page.ts`). La ruta `/invitado` reemplaza, solo dentro de su rama, los servicios de cuenta por fuentes en memoria (`core/guest/guest-training.ts`): catálogo y perfil temporal, la rutina elegida, sin historial, sin adaptación, sin 1RM y sin guardado. No hay borrador (la clave de borradores no tiene dueño y no escribe), ni cola, ni movilidad persistida, ni llamadas al servidor. Al terminar el día se muestra el resumen **una sola vez** con un llamado a crear cuenta; al salir se descarta.
- **Registro.** Si el servidor responde el tope diario de cuentas (500 "Database error saving new user"), se muestra un mensaje corto (`SIGNUP_CAP_USER_MESSAGE`). Con la confirmación de correo activada, `signUp` puede devolver usuario sin sesión: la pantalla dice "Revisa tu correo".
- **Publicar (registrados).** La hoja "Compartir con todos" avisa que el nombre, la descripción y los nombres de los días los ve cualquier persona, incluso sin cuenta, que no pongan datos de salud, y que las notas de cada ejercicio no se ven sin cuenta.

## 5. Intentos abusivos

| Vector | Control | Estado |
|---|---|---|
| Fuerza bruta de login | Límite de Supabase Auth (`sign_in_sign_ups = 30` por 5 min y por IP en local) | Producción [No verificado] |
| Spam de correos (recuperación, confirmación) | `email_sent = 2` por hora en local; con SMTP propio hay que fijarlo en el panel | [No verificado] |
| Enumeración de cuentas | Recuperación: respuesta neutra (solo falla por red o 429). Login: «Correo o contraseña incorrectos». `invite_partner`: UUID falso si no existe. **Registro**: la app muestra siempre «No pudimos crear la cuenta. Si ya tienes una, inicia sesión o recupera tu contraseña.» (`registerErrorMessage` y `translateAuthError`). Supabase puede seguir revelando que el correo existe en su respuesta si la confirmación de correo está desactivada; cerrar el registro o activar la confirmación es configuración del dueño | R-02 (resuelto en la app; falta config) |
| Cuentas masivas (`enable_signup = true`) | Solo el límite de Auth y el CAPTCHA si se activa | R-02 |
| Filas masivas por la API directa (H-1) | Disparadores `BEFORE INSERT` de cuota por persona (`enforce_row_quota`, SQLSTATE `DG010`, mensaje en español): entrenamientos 20.000, series 300 por entrenamiento, calificaciones 50 por entrenamiento, pesos 10.000, medidas 20.000, lesiones 200, rutinas 100, ejercicios por día 60, metas 200, informes semanales 2.000, recomendaciones de carga 30.000, decisiones de adaptación 20.000 (ejercicios propios: 200, `DG004`). El conteo se detiene en el tope y cuesta ~2 ms con 20.000 filas. Cuota blanda: dos inserciones simultáneas en el límite pueden pasarse por una fila. `import_my_workouts`: 2.000 por llamada y **2.000 importados por persona y día** (`import_usage`). `audit_log`: máx. 10.000 modificaciones (UPDATE) por persona y 24 h (1.000 en tablas de solo metadatos), después solo una marca `_audit_cap` por día; los DELETE siempre se auditan | Verificado (`028`, `supabase/tests/quotas_partner.sql`) |
| Cargas enormes por RPC | `log_workout`: máx. 300 series, 50 calificaciones, 12 h de duración, ventana de fecha. `import_my_workouts`: máx. 2000 entrenamientos y 5 MB. Rutinas: 1-7 días, 15 ejercicios/día. Ejercicios propios: máx. 200. Ofertas de rutina compartida: tope por persona | Verificado (`025`, `010`, `024`, `017/019`) |
| Imágenes | 1 MiB, 3 por ejercicio, tipos fijos, ruta fija | Verificado |
| Texto largo | CHECK `profiles.full_name <= 120`, `phone <= 30`; `handle_new_user` trunca la metadata | Verificado (`025`) |
| Abuso de PubMed | Solo desde la pantalla de ciencia; sin datos de la persona salvo lo que escriba en el buscador, que muestra el aviso «La búsqueda se envía a PubMed. No escribas datos personales ni de salud.» (ligado con `aria-describedby`; prueba en `science.page.spec.ts`) | Ver sección 6 |

**Lo que DEBE configurar el dueño en producción** (la configuración real no es visible desde el repo): ver sección 10.

## 6. Datos

### 6.1 Inventario por ubicación

| Ubicación | Qué guarda | Propósito | Retención y borrado |
|---|---|---|---|
| **Navegador (PWA)** `localStorage`, prefijo `avanza.` | Borradores (cuestionario con salud, rutina manual, entrenamiento en curso), rutina en caché, mensajes leídos, caché de PubMed, `session-owner`, cola de pendientes y cabeceras de rechazados | Funcionar sin red y no perder trabajo | Todo salvo pendientes se borra al cerrar sesión (explícito) o al cambiar de persona; un `SIGNED_OUT` involuntario no borra nada. Pendientes: hasta enviarse o descartarse. Rechazados: 30 días. Sin cifrado |
| **Memoria de la app (modo invitado)** | Respuestas del cuestionario temporal, catálogo aprobado, publicaciones y la rutina elegida | Probar sin cuenta | Solo RAM: nada en `localStorage`, IndexedDB ni cola. Se borra al salir, al crear cuenta o al recargar |
| **Navegador (PWA)** sesión `sb-*` | Tokens de Auth | Sesión | Hasta cerrar sesión; legible por scripts del origen (DP-01) |
| **APK** `SharedPreferences` cifradas | Solo la sesión `sb-*` | Sesión | AES-256-GCM, Keystore; sin backup |
| **APK** WebView (`localStorage`) | Lo mismo que el navegador, **sin pasar por el Keystore** | Igual | Protegido solo por el sandbox de Android (R-03) |
| **Service worker** (`ngsw-config.json`) | Archivos estáticos de la app y fotos del catálogo público `free-exercise-db` (hasta 400 entradas, 30 días) | Funcionar sin red | No cachea llamadas a Supabase ni a PubMed ni datos personales |
| **Base (Postgres)** | Perfil (nombre, fecha de nacimiento, sexo, peso, estatura, país), salud, lesiones, medidas, rutinas, entrenamientos (series, RPE, molestias por zona, notas, ánimo/fatiga), mensajes, vínculo de pareja, ejercicios propios, historial de cambios | Funcionamiento de la app | Mientras la cuenta exista; `delete_my_account` borra todo |
| **Base: `consent_records`** (033) | Historial append-only de aceptaciones de la política y del consentimiento de salud, y de sus retiros: tipo, acción, versión `AAAA-MM-DD` y fecha del servidor | Probar qué se aceptó, cuándo y con qué versión | Solo lectura propia (RLS); nadie escribe directo; se borra con la cuenta. Se incluye en `export_my_data`. Sin datos de salud |
| **`audit_log`** | Valor anterior de cada UPDATE/DELETE de tablas de entrenamiento y perfil | Poder corregir sin perder el original | Las columnas de salud se **redactan** (`audit_row`, `019`); la purga borra lo anterior a 13 meses (`purge_audit_log`). Programada mensualmente solo si `pg_cron` existe (`025`): **[No verificado en producción]** |
| **Storage** | Fotos de ejercicios propios | Fotos de técnica | Privado; se borran en `deleteAccount` antes de eliminar la cuenta |
| **Exportaciones** (`export_my_data`, pantalla Datos) | JSON con tus datos, descargado por la persona | Portabilidad | Sin copia en servidor. No incluye las fotos. Es un archivo con datos de salud: responsabilidad de quien lo guarda |
| **Respaldos del dueño** (`scripts/backup.sh`, carpeta `backups/`) | Volcado completo | Recuperación | Fuera de Git (`.gitignore`); **cifrado de los volcados: [No verificado]** |
| **PubMed** (externo) | Solo el texto del buscador que la persona escribe | Evidencia científica | Sin datos de perfil en la consulta (`pubmed.service.ts`). Si la persona escribe datos personales en el buscador, viajan a NCBI |

### 6.2 Lo que se dejó de guardar

- **Teléfono en el registro**: el formulario ya no lo pide ni lo envía (`register.page.ts`). La columna `profiles.phone` y el tipo opcional `SignUpMetadata.phone` siguen existiendo por compatibilidad, con tope de 30 caracteres; no se escribe desde la app.
- **Payload de rechazados**: un entrenamiento rechazado por el servidor guarda solo una cabecera (`client_id`, fecha, nombre del día, cantidad de series, código y mensaje de error). Series, notas y molestias no quedan en el teléfono; las entradas antiguas se migran a este formato (`toRejectedHeader`, `purgeExpiredRejected`). [Cubierto por pruebas unitarias; no se ejecutaron ahora].
- **Dexie/IndexedDB**: ya no se usa. `local-store.ts` es un envoltorio de `localStorage`. La dependencia `dexie` se eliminó de `package.json`.
- **Valores del almacén cifrado en logs**: el plugin nunca los registra.

### 6.3 Lo que se guarda y conviene saber

- La **cola de pendientes** contiene, además de las series, las zonas con molestia o dolor (`discomfort_areas`), notas y fatiga: **datos de salud en texto plano en `localStorage`**, ligados al `uid`, que **sobreviven al cierre de sesión**. En un teléfono compartido, otra persona con acceso al navegador (no a la app) podría leerlos. Ver R-03.
- Los **borradores** del cuestionario contienen lesiones y salud, pero se borran al cerrar sesión.

### 6.4 Borrado de cuenta (`src/app/core/account.service.ts`, RPC `delete_my_account`)

Orden: 1) se borran las fotos del bucket (`<uid>/`); 2) RPC `delete_my_account` (borra `auth.users`; la cascada elimina perfil, salud, rutinas, entrenamientos, mensajes, vínculo y ejercicios propios); 3) limpieza local, incluida la cola y `session-owner`. Cada paso solo corre si el anterior terminó, así que un fallo se puede reintentar.

**Qué pasa con lo compartido con la pareja**:
- Un ejercicio propio que la pareja **usa** (en rutina, serie, calificación o preferencia) **se traspasa a la pareja**: pasa a `personal`, **sin fotos**, con el nombre original (o sufijo « (traspasado)» si choca). Así no se le rompe ninguna rutina ni historial. Queda con la pareja el nombre y las instrucciones que ya había compartido, y se ignora el tope de 200 ejercicios al heredarlo.
- Los ejercicios que nadie más usa se borran.
- Las rutinas ya aceptadas por la pareja son copias suyas y permanecen. El vínculo de pareja desaparece.
- Lo cubre `supabase/tests/account_limits.sql` (no ejecutado ahora).

### 6.5 Consentimiento de datos de salud y política de privacidad (migración 033)

- **Qué se prueba.** `consent_records` guarda cada aceptación de la política (`accept_privacy_policy(p_version)`), cada consentimiento de salud y cada retiro, con la versión y `recorded_at = now()` del servidor. `authenticated` solo tiene `SELECT` con RLS `user_id = auth.uid()`; `anon` no tiene nada. Un disparador BEFORE en `health_profiles` fija `consent_at` con `now()` (o lo conserva) y lo anula sin consentimiento, así que ni la app ni un UPDATE directo eligen la fecha; un AFTER (`SECURITY DEFINER`, `search_path = ''`) anota el registro venga de `save_onboarding`, del retiro o de una escritura directa. La versión (`health_profiles.consent_health_version`, `AAAA-MM-DD` validada por `_is_policy_version`) la envía la app (`PRIVACY_POLICY_VERSION`); es una declaración del cliente, la fecha no. Los consentimientos anteriores a la 033 no tienen registro ni versión.
- **Versión vigente.** `src/app/core/privacy-policy-version.ts`. `ConsentService.needsPolicyAcceptance()` es verdadero si la versión aceptada difiere. Subirla obliga a aceptar de nuevo.
- **Retiro y borrado (`_wipe_health_data(uid)`, interna, sin `EXECUTE` para nadie).** La llaman `withdraw_health_consent()` (solo la propia cuenta, idempotente), el disparador `health_consent_after` en **cualquier** transición de consentimiento a falso (`UPDATE` directo, `save_onboarding` con `consent_health_data: false`) y al **borrar la fila** de `health_profiles`. Borra: `injury_records` y `exercise_clearances`; en `health_profiles`, embarazo (vuelve a `no`), condición médica, notas, sueño, estrés y fase nutricional; en `workout_logs`, `discomfort_areas`, `discomfort_note` y `discomfort_score`; embarazo, lesiones y condiciones de la instantánea de las publicaciones propias; **todos** los `weekly_reports` y **todas** las `adaptation_decisions` de la persona (sus textos y datos usados pueden incluir dolor; separarlos por texto sería frágil; se regeneran); y las `load_recommendations` cuyo motivo o evidencia mencionan dolor, molestia o lesión. **Se conserva** (decisión documentada): la cuenta, el perfil, las rutinas, los entrenamientos, las series y sus notas libres (`workout_logs.notes`, `set_logs.note`: las escribe la persona y las borra desde Datos), el peso y las medidas corporales y las recomendaciones neutras. Queda constancia en `consent_records` y `audit_log` sin datos de salud.
- **Versiones de una lista cerrada.** `_published_policy_versions()` devuelve las versiones publicadas (hoy solo `2026-12-21`); `accept_privacy_policy`, el disparador `BEFORE` de `health_profiles` y los `CHECK` solo aceptan esas (otra versión: `22023` o `23514`). **Cada cambio de la política exige una migración nueva que agregue la versión a esa función, junto con `PRIVACY_POLICY_VERSION`** (`src/app/core/privacy-policy-version.ts`).
- **Cuota.** `consent_records` tiene tope de 200 filas por persona solo para aceptaciones: un retiro nunca falla por cuota.
- **Auditoría de autorizaciones.** Desde la 033 el disparador de `exercise_clearances` redacta `note` (antes quedaba el texto en `audit_log` al revocar o borrar) y se limpiaron las notas ya auditadas.
- **Pendiente de revisión.** Datos fuera de la base que el retiro no alcanza: la cola offline de entrenamientos pendientes (`discomfort_areas`, notas) en `localStorage` y los borradores de rutina; un dato derivado puede seguir en textos de justificación de rutinas ya generadas y en `adaptation_decisions`. `save_onboarding` y los UPDATE directos aún permiten guardar salud con `consent_health_data = false` (la app lo impide con su pantalla, no la base).

### 6.6 Endurecimiento tras la auditoría VULN (migración 034)

Probado en `supabase/tests/hardening_034.sql` (datos sintéticos, dentro de `scripts/test-db.sh`).

- **VULN-002 · metadato del registro.** `handle_new_user` copiaba nombre, teléfono, nacimiento, sexo, peso, estatura y país de `raw_user_meta_data` a `profiles`, pero el dato seguía en `auth.users` y en cada JWT. Un disparador `BEFORE INSERT` (`scrub_user_metadata`) guarda ese metadato en una variable local de la transacción (una por usuario) y lo quita de la fila; el disparador `AFTER` existente crea el perfil desde esa variable. GoTrue hace después del `INSERT` un `UPDATE` con el metadato completo, por eso el disparador también actúa en `UPDATE OF raw_user_meta_data` y, si el perfil ya existe, vuelve a quitar las claves (prueba A9). La app no lee `user_metadata` (solo `profiles`). **Verificado con GoTrue local** (registro de prueba por `/auth/v1/signup`): en `auth.users` no queda ninguna de las 7 claves, el perfil conserva los datos y el JWT obtenido tras el primer refresco ya no las trae. **Límite:** el JWT y la respuesta del propio `signUp` salen del usuario en memoria de GoTrue y aún las incluyen hasta el primer refresco (la app no los lee). La migración también limpia las cuentas existentes; si el rol que migra no tiene permiso solo avisa (`NOTICE`) y hay que ejecutar a mano, como `postgres` en el editor SQL del panel: `update auth.users u set raw_user_meta_data = u.raw_user_meta_data - array['full_name','phone','birth_date','gender','weight_kg','height_cm','country'] where exists (select 1 from public.profiles p where p.id = u.id);`
- **VULN-003 · topes de longitud.** `CHECK` (creados `NOT VALID` y validados) en `profiles.country` (60), `health_profiles.places/past_activities/sports` (30 elementos de 80; función `_text_array_ok`), `place_equipment` (objeto, < 8000 bytes), `injury_records.body_area` (60), `routines.goal/place` (120), `fitness_goals.measure_kind` (60) y `exercise_id` (80) en las 9 tablas de escritura directa. Una prueba barre el catálogo y falla si aparece una columna `text`/arreglo/`jsonb` escribible sin restricción.
- **VULN-006 · alias de publicación.** Solo letras latinas con tildes y ñ, dígitos, espacio, punto y guion (sin cirílico, emojis ni invisibles). La lista de bloqueo (`dinovance|oficial|admin|soporte`) se aplica tras normalizar (minúsculas, tildes, sin separadores; se pliegan 0/1/3/4/5/7 y l/I a o/i/e/a/s/t/i, así `admln`, `oficiaI` y `Sopor7e` se rechazan). Error `22023`. Cambio visible: los alias con emoji o `_`/`'` ya no se aceptan.
- **VULN-010 · invitaciones.** `my_partner_v2()` (nueva; `my_partner()` no cambia) agrega `partner_email_masked` (`an***@e***.cl`) solo en la invitación entrante pendiente; `mask_email(text)` es una función pura sin acceso para clientes. `invite_partner` limita a 5 invitaciones que respondan por emisor y 24 h (`DG010`, tabla `partner_invite_log` sin privilegios ni políticas; los intentos que fallan revierten su fila).
- **VULN-011 · borrado de cuenta.** `delete_my_account` pone `routines.shared_by_name = 'tu pareja'` en lo que la cuenta compartió antes de borrarla.
- **VULN-014 · privilegios.** `authenticated` pierde `INSERT`/`UPDATE` sobre `partner_links` (queda `DELETE`, política `vinculo_borrar`) y todo sobre `app_migrations`. Una prueba exige que cada privilegio de tabla de `authenticated` tenga una política que lo respalde. Se conservan `SELECT` en `import_usage`, `routine_publications` y `audit_log`: los usan `import_my_workouts`/`export_my_data` (`SECURITY INVOKER`) y la pantalla de datos.
- **Consentimiento exigido por la base.** Los disparadores `health_consent_guard` e `injury_consent_guard` rechazan con `DG012` guardar embarazo, condición o notas médicas, sueño, estrés, fase nutricional o lesiones sin `consent_health_data`, cuando escribe `authenticated` (directo o por `save_onboarding`). En filas anteriores solo se rechaza lo que se CAMBIA a un valor no vacío; vaciar y `withdraw_health_consent` siempre pasan. Las RPC `SECURITY DEFINER`, `service_role` y las migraciones quedan fuera. **Lo que la guarda NO cubre** (se documenta como límite conocido): `body_metrics` y `body_measurements` (peso y medidas no son datos del cuestionario de salud y el retiro no los borra), las molestias de `workout_logs` y las autorizaciones de ejercicios, que se escriben por RPC `SECURITY DEFINER` (`log_workout`, `grant_exercise_clearance`) y no pasan por ella, y las notas libres de entrenamientos y series. Lo que el retiro borra y conserva está en la sección 6.5.
- **Reversa.** `down/034_hardening.down.sql` restaura idénticas (md5, verificado en `test-db.sh`) `handle_new_user`, `publish_routine`, `invite_partner` y `delete_my_account`. No restaura el metadato ya limpiado ni nombres ya anonimizados.

## 7. Validación de entradas

La validación del cliente mejora la experiencia; **el control es el de la base**. Límites verificados en el código:

| Entrada | Cliente | Servidor |
|---|---|---|
| Registro | Nombre >= 3; edad 14-100; peso 20-400 kg; estatura 80-250 cm; correo válido; contraseña >= 8 con letras y dígitos (`register.page.ts`) | `handle_new_user` trunca nombre (120) y país (60); CHECK de longitud en `profiles`. CHECK en `profiles`: peso 20-400 kg, estatura 80-250 cm, `gender` en lista cerrada. La edad (14-100) también se valida en el servidor con el disparador `profiles_birth_date_check` (al insertar o cambiar `birth_date`, 22023; no es un CHECK porque depende de la fecha actual); si un valor viene mal formado, `handle_new_user` crea el perfil vacío en vez de fallar |
| Contraseña (alta y cambio) | `isValidPassword`: >= 8, letras y dígitos | Supabase Auth: `minimum_password_length = 8`, `password_requirements = letters_digits` (local; **producción [No verificado]**) |
| Recuperación | Correo no vacío; mensaje neutro | Límites de Auth |
| Entrenamiento (`log_workout`) | Tipos TypeScript, escalas 1-10 | Sesión obligatoria; fechas coherentes, duración <= 12 h, no más de 1 día en el futuro, no más de 180 días atrás; <= 300 series; <= 50 calificaciones; molestia 0-10; unidad, tipo, motivo y tipo de serie en listas cerradas; `reps <= 200`, `weight_kg <= 1000` (CHECK de `006`) |
| Importación | Archivo `.json`/`.csv` de hasta 5 000 000 bytes (`data.page.ts`) | `import_my_workouts`: lista <= 2000 entrenamientos, <= 5 MB, solo escribe en la cuenta de quien llama |
| Ejercicio propio | Mismas reglas en `own-exercise.model.ts` | `_own_exercise_clean`: nombre 2-60 sin caracteres de control; categoría, equipo, músculos, patrón, nivel, mecánica y tipo de fuerza en listas cerradas; <= 8 pasos de 1-300 caracteres; <= 3 imágenes con ruta del propio `<uid>`; máx. 200 ejercicios; nombre único por persona |
| Foto | Recompresión a WebP/JPEG, lado <= 1280 px, <= 1 MiB | Bucket: 1 MiB, `image/webp`/`image/jpeg`, ruta fija |
| Invitación de pareja | Correo con formato válido | `invite_partner`: correo 1-254, no a sí mismo, un solo vínculo, respuesta neutra |
| Rutinas | Validación de seguridad compartida (`src/app/core/safety/`) | Límites de días y ejercicios por día (`010`, `011`); validación de seguridad al guardar (`020`, `021`) |
| Búsqueda en PubMed | Se quitan `[`, `]` y `"`; mínimo 3 caracteres | No aplica (servicio externo) |

Salida: no hay `innerHTML` ni `bypassSecurityTrust*` en `src/app`; todo texto se interpola con el enlace de datos de Angular.

## 8. Casos del mundo real

| Caso | Comportamiento |
|---|---|
| **Reloj del teléfono desfasado** | El servidor rechaza un entrenamiento que empiece más de 1 día en el futuro o con fechas incoherentes (`22023`, rechazo definitivo con aviso). Un reloj atrasado más de 180 días impide registrar. `finished_at` ausente usa `now()` del servidor. La validez del JWT depende del reloj del servidor, no del teléfono |
| **Sin red** | El entrenamiento queda en cola local y se envía al volver la red o la app a primer plano. Un entrenamiento que espere más de 180 días en la cola será rechazado al enviarse (caso extremo) |
| **Dos dispositivos** | Cada uno tiene su sesión y su cola. `client_id` evita duplicados si ambos envían lo mismo. Los borradores no se sincronizan entre dispositivos. Al cambiar la contraseña se cierran las demás sesiones (con red) |
| **Vínculo roto** | Cualquiera de las dos lo borra (`vinculo_borrar`): el resumen de la pareja deja de estar disponible de inmediato; las rutinas ya copiadas quedan en cada cuenta |
| **Reinstalar la APK** | Sesión y cola local se pierden (sin backup); hay que iniciar sesión. Los datos del servidor no se tocan |
| **Actualizar la PWA con cola pendiente** | La cola está en `localStorage` y no depende del service worker: sobrevive a la actualización. Las entradas con versión desconocida (`QUEUE_VERSION`) no se envían y se pueden descartar con confirmación |
| **Borrar la cuenta** | Ver 6.4. Sin red falla el primer paso y se puede reintentar; nada queda a medias en la base |
| **Enlace de recuperación abierto en otro navegador** | Con PKCE el `?code=` solo se canjea en el navegador que lo pidió (guarda un verificador local); en otro navegador no inicia sesión. Hay que pedir otro enlace desde el mismo navegador. [Comportamiento de Supabase; no probado aquí] |
| **APK que recupera la contraseña vía navegador** | La APK pide el enlace con `redirectTo = publicAppUrl/restablecer` (`https://avanza.dinovance.cl`); abre la PWA en el navegador, se cambia la contraseña allí y luego se inicia sesión en la APK. La APK no procesa el enlace. **La URL debe estar en las Redirect URLs del panel** (sección 10) |
| **Sesión caducada en pleno entrenamiento** | El guardado se encola (`session_expired`); se pide volver a entrar. Si el refresco falla del todo, el borrador y la cola se conservan y se recuperan al volver a entrar la misma persona (R-06 resuelto) |

## 9. Dependencias de producción

Verificado contra `package.json` (la rama no agregó dependencias; solo **eliminó `dexie`** y subió la versión de la app a 0.0.3). Un repaso del uso en `src/`:

| Dependencia | Para qué se necesita |
|---|---|
| `@angular/common`, `core`, `compiler`, `forms`, `platform-browser`, `router` | Framework de la interfaz |
| `@angular/service-worker` | PWA y caché sin red (`ngsw-config.json`) |
| `@ionic/angular`, `ionicons` | Componentes e iconos |
| `@supabase/supabase-js` | Cliente de Auth, base y Storage (`supabase.service.ts`) |
| `@capacitor/core` | Puente nativo; registra el plugin `SecureStore` y detecta plataforma |
| `@capacitor/android` | Proyecto de la APK |
| `@capacitor/app` | **[Verificado]** Importado directamente en `workout.service.ts` (evento `resume` para vaciar la cola) y, además, su `AppPlugin.java` dispara el evento `backbutton` del documento que Ionic escucha (`@ionic/core`, `p-CixYrL7E.js`) para el botón atrás de Android |
| `@capacitor/haptics`, `@capacitor/keyboard`, `@capacitor/status-bar` | **No se importan en `src/`**: **[Verificado]** `@ionic/core` los usa con `isPluginAvailable("Haptics")`, `isPluginAvailable("Keyboard")` e `isPluginAvailable("StatusBar")` (`node_modules/@ionic/core/components/p-CEW4RXZO.js`, `p-BMPN55of.js`, `p-B9WD9GEd.js`). Quitarlos desactiva esas funciones nativas en la APK |
| `three` | Maniquí 3D del mapa corporal (`body-map.component.ts`) |
| `rxjs` | Dependencia de Angular/Ionic |
| `tslib` | Dependencia del compilador de TypeScript |
| ~~`dexie`~~ | **Eliminada**: no se usaba (`local-store.ts` usa `localStorage`) |

El resto (`devDependencies`) no llega al paquete publicado. El control `npm audit` corre en `.github/workflows/ci.yml`; no se ejecutó al escribir este documento.

## 10. Checklist del dueño para producción

La configuración de Auth de producción **no se ve desde el repositorio**: todo lo de esta lista es acción manual y está **[No verificado]** hasta que lo confirmes en el panel.

**Panel de Supabase (Authentication)**
- [ ] URL Configuration > **Redirect URLs**: `https://avanza.dinovance.cl/restablecer`.
- [ ] **Site URL**: `https://avanza.dinovance.cl`.
- [ ] **SMTP propio** (el de Supabase tiene límite bajo y remitente genérico) y plantillas de correo en español.
- [ ] Seguridad de contraseña: longitud >= 8 y **letras y dígitos**; activar **secure password change**.
- [ ] **Confirmación de correo ACTIVADA** (obligatoria con el registro abierto de la migración 032; ver 4.6), o **cerrar el registro** (`enable_signup = false`) cuando ya estén las dos cuentas.
- [ ] Sessions: **rotación de refresh token** activada y reuse interval de 10 s; vida del JWT (por defecto 1 h).
- [ ] Rate limits: revisar login, correos y verificaciones; considerar CAPTCHA.

**Base de datos**
- [ ] Respaldo previo (`scripts/backup.sh`, ejecutado por el dueño; cifrar y guardar fuera de Git).
- [ ] Aplicar las migraciones **024 y 025** (las aplica `deploy.yml` al hacer push a `main`; las reversas están en `supabase/migrations/down/`). La 025 agrega CHECK `NOT VALID`+`VALIDATE` y puede dejar avisos si hay filas fuera de rango.
- [ ] Habilitar la extensión **`pg_cron`** (Dashboard > Database > Extensions) y volver a aplicar/ejecutar la parte de purga de la 025; si no, programar `select public.purge_audit_log();` a mano. Comprobar `select * from cron.job`.
- [ ] **Storage** habilitado y bucket **`exercise-images`** privado con sus políticas (la 024 lo crea si tiene privilegio; si avisa «Sin privilegio sobre storage.*», crearlo a mano).
- [ ] Ejecutar `scripts/test-db.sh` en local antes de desplegar.

**Pruebas manuales en Android (APK de depuración)**
- [ ] Iniciar sesión, matar el proceso y reabrir: sigue con sesión.
- [ ] Cerrar sesión, matar el proceso y reabrir: pide login.
- [ ] Cambiar de usuario: no aparecen borradores ni rutina de la persona anterior.
- [ ] Reinstalar: pide login; el servidor conserva los datos.
- [ ] Cámara y galería en ejercicio propio: la foto se sube, se ve y respeta los límites.
- [ ] Recuperar contraseña desde la APK: llega el correo, abre la PWA, se cambia y se vuelve a entrar.
- [ ] Modo avión: terminar un entrenamiento, reconectar y confirmar que se sincroniza.

**Otros**
- [ ] Secretos solo en GitHub Secrets (`SUPABASE_DB_URL`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`); entorno `production` con aprobación.
- [ ] Para publicar la APK fuera de pruebas: `npm run android:release` con la clave propia (ver 4.4); `android:apk` sigue generando la APK de depuración.

## 11. Riesgos residuales y decisiones pendientes

| ID | Riesgo | Por qué se acepta / qué falta |
|---|---|---|
| **DP-01** | Sesión web en `localStorage`, expuesta a XSS | Cambiar a cookie HttpOnly exige un Worker, proxy y CSRF; es una decisión de arquitectura del dueño. Se mitiga con CSP estricta y sin HTML inyectado. Decidir si el riesgo es aceptable para dos personas |
| H-11 | La `028` intenta quitar los privilegios por defecto amplios de `supabase_admin` en `public` (como la 019 hizo con `postgres`); en Supabase alojado el rol que migra no puede y solo emite un NOTICE. Las tablas ya tienen revocaciones explícitas, así que solo afecta a objetos futuros creados por `supabase_admin` (panel) | Revisar en el panel que lo creado a mano no reciba `anon`/`TRUNCATE` |
| R-02 | **Resuelto en la app** (mensaje neutro en el registro). Además la `028` exige correo confirmado para vincular parejas y limita las filas por persona (tabla de la sección 5), lo que acota el daño de una cuenta extraña. Pendiente de configuración del dueño: `enable_signup` abierto y Supabase puede exponer «ya registrado» sin confirmación de correo | Útil mientras el dueño crea las dos cuentas; después cerrar el registro o activar confirmación de correo |
| R-03 | **Decisión documentada.** La cola pendiente (con molestias y notas) y los borradores están en texto plano en `localStorage` (PWA y WebView de la APK) y la cola sobrevive al cierre de sesión | Es necesario para no perder entrenamientos hechos sin red. Se borra al sincronizar y se puede descartar al cerrar sesión (`discardPending()`, con confirmación en la UI). En la APK se podría cifrar con el mismo Keystore si el dueño lo pide |
| R-04 | **Resuelto.** `removeItem`/`setItem` usan `commit()`, borran el archivo si hace falta y rechazan si no pueden; el adaptador reintenta, deja constancia y no devuelve la sesión | Sin prueba en dispositivo |
| R-05 | Sin red al cambiar la contraseña, otras sesiones no se revocan al instante | Caducan al agotarse el JWT y fallar el refresco |
| R-06 | **Resuelto.** Un `SIGNED_OUT` involuntario ya no borra borradores ni cola | Se limpian solo en el cierre explícito o al entrar otra persona |
| R-07 | `style-src 'unsafe-inline'` y `connect-src` con el dominio del proyecto | Ionic/Angular inyectan estilos; no afecta a `script-src` |
| R-08 | **Resuelto.** Se eliminó `<access origin="*" />` de `res/xml/config.xml` | Capacitor no lo usa; compila |
| R-09 | El campo `profiles.phone` sigue en el esquema y en el tipo `SignUpMetadata` | Compatibilidad con cuentas y la migración; no se envía desde la app |
| R-10 | **Resuelto.** La edad (14-100) se valida en el servidor con el disparador `profiles_birth_date_check` (migración 025) | Filas antiguas fuera de rango no se tocan |
| R-11 | El volcado de `scripts/backup.sh` no está cifrado por el script [No verificado] | Cifrar y guardar fuera del repositorio |
| H-13 | Las fotos del catálogo se pedían a `raw.githubusercontent.com/yuhonas/free-exercise-db/main/` (rama mutable) | **Corregido.** `exerciseImagesBaseUrl` (`src/environments/environment*.ts`) y la fuente de `scripts/import-exercises.mjs` apuntan al commit `a304abf2afcf2d2e89db658431f2a1ae52b5ebf1` (imagen de prueba: 200). Para actualizar el catálogo se cambia el SHA a propósito; `src/supply-chain.spec.ts` exige 40 hex. El patrón de `ngsw-config.json` y la CSP (solo host) no cambian |
| R-12 | Autenticación biométrica o de pantalla para abrir la APK | No se exige (el token debe refrescarse en segundo plano). Si el dueño la quiere, requiere un diseño aparte |

## Cómo reverificar este documento

- Base de datos: `npm run db:start` y `scripts/test-db.sh` (solo contra la base local).
- Cliente: `npm run lint` y `npm run test:unit`.
- Dependencias: `npm audit --omit=dev` (solo lectura).
- Producción: revisión manual del panel de Supabase según la sección 10; nada de esto se prueba desde el código.
