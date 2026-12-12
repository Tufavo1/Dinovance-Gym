# Dinovance Gym

Aplicación privada de entrenamiento para dos personas, con rutinas adaptadas a los objetivos y al
nivel de cada una. No es un producto público y no acepta contribuciones.

## Arquitectura

Visión general de las piezas y de cómo se comunican:

```mermaid
flowchart LR
    C[Cliente PWA<br/>Ionic + Angular, Capacitor] -->|archivos estáticos| H[Cloudflare Workers<br/>hosting estático]
    C -->|autenticación y datos| S[(Supabase<br/>Auth + Postgres)]
    C -->|consulta de referencias| P[PubMed]
```

- **Cliente:** aplicación web progresiva con Ionic y Angular, empaquetable para móvil con Capacitor.
  Concentra la interfaz y las reglas de entrenamiento.
- **Hosting:** Cloudflare Workers sirve solo archivos estáticos.
- **Sin servidor de aplicación propio:** el cliente conversa directamente con Supabase.
- **Datos:** Supabase aporta autenticación y Postgres, con aislamiento de los datos por usuario
  en la propia base.
- **Referencias científicas:** el cliente consulta PubMed para respaldar las recomendaciones.

## Motor de entrenamiento

El motor es determinista y se basa en reglas verificables, no en plantillas genéricas.
Las restricciones de salud nunca se relajan para que una rutina "salga". El flujo, a alto nivel:

1. Perfil de la persona: objetivo, nivel, disponibilidad, equipo y restricciones de salud.
2. Generación de la rutina.
3. Validación de seguridad, compartida entre el generador y el creador manual de rutinas.
4. Sesión de entrenamiento.
5. Evaluación tras cada ejercicio.
6. Adaptación de las sesiones futuras y progresión.
7. Informe semanal.

## Revisión del catálogo LogPress

El adaptador [prepare-logpress.mjs](scripts/catalog-review/prepare-logpress.mjs) prepara los datos
MIT de LogPress para revisión humana. El JSON enumera los candidatos, los posibles duplicados y
los campos que requieren validación de anatomía, equipo o español de Chile.
[Licencia original del dataset](scripts/catalog-review/LOGPRESS-LICENSE.txt)

Guarda el resultado de esta consulta al catálogo local como `catalogo-local.json`.

```sql
select coalesce(json_agg(json_build_object(
  'id', id, 'name', name, 'name_es', name_es, 'equipment', equipment
) order by id), '[]'::json)
from public.exercises;
```

Descarga el JSON de la [revisión fijada](https://github.com/hasaneyldrm/exercises-dataset/blob/7455efae41b330c265e7cd4b78dfa848e7ce5ebd/data/exercises.json)
y genera el lote con el adaptador, que comprueba su SHA-256.

```bash
node scripts/catalog-review/prepare-logpress.mjs exercises.json --existing catalogo-local.json > lote-logpress.json
```

Para probar la carga en una base desechable con nombre que empiece por `dinovance_catalog_review_`,
genera el SQL con `--sql`. Este archivo escribe en `catalog_review.logpress_candidates`, que es
privado y está separado del catálogo que consumen la aplicación y el generador. `--undo-sql` genera
la reversa de los candidatos de esa revisión. Los GIF y las imágenes tienen licencia separada.
[Condiciones de los recursos visuales](https://github.com/hasaneyldrm/exercises-dataset/blob/main/NOTICE.md)

## Ejercicios propios

Si un ejercicio no está en el catálogo, se puede crear desde «Crear mi rutina» o desde el editor
de rutina con «¿No está? Crear ejercicio». Quien lo crea elige si es solo suyo o compartido con su
pareja. Admite hasta 3 fotos de cámara o galería: el teléfono las reduce y las recodifica antes de
subirlas, lo que elimina la ubicación y los datos de la cámara, y se guardan en el bucket privado
`exercise-images` de Supabase Storage. El generador automático no usa ejercicios propios; se marcan
«Sin revisar» porque su revisión de seguridad depende del músculo y del movimiento elegidos.
Migración [024_own_exercises.sql](supabase/migrations/024_own_exercises.sql); requiere Storage
habilitado en el proyecto.

## Funcionamiento sin conexión

La rutina activa está disponible sin red. Los entrenamientos terminados sin conexión quedan en una
cola y se sincronizan al recuperarla. La aplicación avisa cuando hay una versión nueva.

## Android (APK firmada)

La APK oficial se publica como GitHub Release y se instala directamente en los dos teléfonos.

**Crear la clave de firma (una sola vez)**, fuera del repo:

```bash
mkdir -p ~/.dinovance && chmod 700 ~/.dinovance
keytool -genkeypair -v -keystore ~/.dinovance/dinovance-release.jks -alias dinovance \
  -keyalg RSA -keysize 4096 -validity 10000
chmod 600 ~/.dinovance/dinovance-release.jks
```

Luego copia `android/keystore.properties.example` a `android/keystore.properties` (ignorado por git) y rellénalo; o define
`DINOVANCE_KEYSTORE_FILE`, `DINOVANCE_KEYSTORE_PASSWORD`, `DINOVANCE_KEY_ALIAS` y `DINOVANCE_KEY_PASSWORD`. Sin esa
configuración el build release falla con un mensaje claro (nunca usa la clave de depuración).

- La clave y sus contraseñas **nunca** van al repositorio.
- Respalda el `.jks` y sus contraseñas **cifrados y fuera del PC**. Si se pierde, no se pueden publicar actualizaciones: habría que desinstalar y reinstalar.
- Compilar: `npm run android:release`. El APK queda en `android/app/build/outputs/apk/release/app-release.apk`.
- Pasar de la APK de depuración a la firmada exige **desinstalar la de depuración una vez** (firmas distintas). Antes, sincroniza los entrenamientos pendientes; los datos en la nube no se pierden.

## Calidad

- Pruebas automatizadas unitarias y de extremo a extremo.
- Análisis estático y de seguridad.
- Integración y despliegue continuos, con revisión previa a cada publicación.
- Seguridad, sesión, permisos y datos personales: [docs/SEGURIDAD-Y-DATOS.md](docs/SEGURIDAD-Y-DATOS.md).

---

Uso privado. Todos los derechos reservados.
