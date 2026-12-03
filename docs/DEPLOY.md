# Guía de despliegue (para el dueño)

Esta guía la ejecutas tú. Ningún agente despliega: **un push a `main` publica en producción y migra la base real**.
No pegues aquí cadenas de conexión ni claves; los valores van en tu terminal o en los secretos de GitHub.

## 1. Qué contiene esta versión (rama `motor-adaptativo`)

- Motor adaptativo: prescripción por rol de ejercicio, RIR objetivo, progresión semanal y adaptación tras cada sesión.
- Validación de seguridad compartida entre generador y creador manual (lesiones, embarazo, equipo), también en la base.
- Migración 019: saneamiento de privilegios, auditoría sin datos sensibles, `log_workout` idempotente.
- Migración 020: catálogo `safety_rules` y bloqueo de ejercicios contraindicados en las RPC.
- Migración 021: trigger de seguridad en `routine_exercises` y ofertas de rutina entre la pareja (compartir requiere aceptación).
- Migración 022: persistencia adaptativa (`prescription`, tipo de serie, `adaptation_decisions`) y exportación ampliada.

## 2. Verificación local previa

Desde la raíz del proyecto:

```bash
npm ci                      # instala dependencias exactas
npm run lint                # ESLint, tipos y Prettier
npx ng test --no-watch      # pruebas unitarias
npm run db:start            # levanta Supabase local (necesario para el siguiente paso)
bash scripts/test-db.sh     # pruebas SQL sobre una copia desechable; aplica las migraciones dos veces
npx playwright test         # pruebas e2e (levanta la app en el puerto 4200)
npx ng build                # build de producción
```

Todo debe terminar en verde antes de seguir.

## 3. Commit de la rama

```bash
cd /home/jromero/proyectos/Dinovance-Gym
git status
git add src/ e2e/ scripts/ docs/ README.md \
        supabase/migrations/ supabase/tests/ supabase/schema.sql \
        .github/workflows/ci.yml \
        package.json package-lock.json
# Opcional, si quieres versionar la configuración de agentes:
git add CLAUDE.md .claude/agents/
git status      # revisa que no entre nada inesperado (backups/, .env*)
git commit -m "Motor adaptativo, seguridad compartida y migraciones 019-022"
git push -u origin motor-adaptativo
```

- `supabase/migrations/` incluye `down/`.
- Revisa antes de añadir y decide: `.continue/` y `.clinerules` (configuración de otras herramientas). Si no los quieres, no los añadas.
- Nunca añadas `.env*` ni `backups/`.
- Si `package.json` o `package-lock.json` no cambiaron, git simplemente no los incluirá.

Pull request a `main`:

```bash
gh pr create --base main --head motor-adaptativo \
  --title "Motor adaptativo, seguridad compartida y migraciones 019-022" \
  --body "Ver docs/DEPLOY.md"
```

Alternativa: abrir el PR desde la página de GitHub. `ci.yml` correrá en el PR (lint, pruebas, build, e2e, `npm audit`, búsqueda de secretos). **No fusiones hasta haber hecho los pasos 5 y, si quieres, 6.**

## 4. Qué pasa al fusionar o hacer push a `main`

`deploy.yml` se dispara si cambia `src/`, `supabase/`, `scripts/`, `package*.json`, `angular.json`, `ngsw-config.json`, `wrangler.jsonc`, `tsconfig*.json` o el propio workflow (o a mano con *Run workflow*). Un cambio solo de documentos no despliega. Usa el environment `production` (puede exigir tu aprobación). Pasos, en orden; si uno falla, los siguientes no corren:

1. `npm ci`, `npm run lint`, `npx ng test --no-watch`, `npx ng build`.
2. Migraciones: `scripts/migrate.sh --dry-run` y luego `scripts/migrate.sh`, con el secreto `SUPABASE_DB_URL`. Cada migración corre en una transacción con su registro en `public.app_migrations`.
3. Publicación en Cloudflare con Wrangler, con los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`.
4. Prueba rápida del sitio: HTTP 200, cabeceras de seguridad y `ngsw.json` sin caché (variable opcional `SITE_URL`).

Las migraciones se aplican **antes** de publicar la app: durante unos minutos la app anterior corre contra la base nueva.

## 5. Antes de producción

### Respaldo

- Opción A: panel de Supabase, sección Backups.
- Opción B (cadena de conexión que solo tú tienes):

```bash
SUPABASE_DB_URL="postgresql://…" scripts/backup.sh
```

El archivo queda en `backups/` (fuera de git) y contiene datos personales y de salud: guárdalo cifrado.

### Riesgos por migración

| Migración | Riesgo |
| --- | --- |
| 019 | **UPDATE irreversible** sobre `audit_log`: anonimiza valores sensibles ya copiados (salud, lesiones, medidas, perfil). No hay DELETE, pero los valores originales no se recuperan salvo desde el respaldo. También quita privilegios a `anon` y a catálogos, historial y `app_migrations`. |
| 020 | Agrega `safety_rules` y endurece `insert_routine_exercise` y `swap_exercise`: guardar un ejercicio contraindicado ahora falla con `CONTRA_LESION: …`. No toca datos. |
| 021 | Trigger en `routine_exercises` y tabla `routine_share_offers`. **Compartir rutina pasa a requerir aceptación** de la otra persona. Despliega migración y app juntas: la app anterior compartiría y esperaría un efecto inmediato. |
| 022 | Columnas nuevas (`prescription`, `set_kind`, `shortfall_reason`, `discomfort_score`) y tabla `adaptation_decisions`. Solo agrega; **su reversa elimina datos adaptativos**. |

## 6. Opción: aplicar las migraciones a mano antes del push

Si prefieres controlar el orden:

```bash
SUPABASE_DB_URL="postgresql://…" scripts/migrate.sh --dry-run   # solo lista qué se aplicaría
SUPABASE_DB_URL="postgresql://…" scripts/migrate.sh             # aplica las pendientes
```

Luego, al hacer push, el deploy las verá como ya aplicadas (`= nombre (ya aplicada)`). Recuerda que la app anterior seguirá en producción hasta que publiques, y que con 021 el compartir cambia de comportamiento solo con la app nueva.

## 7. Verificación posterior (solo lectura)

Ejecuta en el SQL Editor de Supabase:

```sql
-- Migraciones registradas (deben llegar hasta 022)
select name, applied_at from public.app_migrations order by name desc limit 6;

-- Reglas de seguridad (esperado: 101)
select count(*) from public.safety_rules;

-- Funciones SECURITY DEFINER (esperado: 12, todas con search_path vacío)
select p.proname, p.proconfig
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
order by 1;

-- Funciones de public ejecutables por anon (esperado: ninguna fila)
select p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and has_function_privilege('anon', p.oid, 'EXECUTE');
```

En `proconfig` cada función debe mostrar `{search_path=""}`.

Prueba de humo en la app publicada: iniciar sesión, generar o abrir una rutina, entrenar, guardar el entrenamiento, y en Pareja crear una oferta de rutina y aceptarla desde la otra cuenta.

## 8. Plan de reversa

1. Si el problema es solo de la app: en Cloudflare vuelve a la versión anterior (`npx wrangler rollback` o desde el panel). Las migraciones son aditivas, así que la app anterior sigue funcionando (salvo lo indicado de 021).
2. Si hay que revertir la base, una migración a la vez y en orden inverso, con respaldo previo:

```bash
SUPABASE_DB_URL="postgresql://…" scripts/migrate-down.sh 022
SUPABASE_DB_URL="postgresql://…" scripts/migrate-down.sh 021
SUPABASE_DB_URL="postgresql://…" scripts/migrate-down.sh 020
SUPABASE_DB_URL="postgresql://…" scripts/migrate-down.sh 019
```

   `migrate-down.sh` ejecuta el `down/NNN_*.down.sql` (y reaplica las migraciones que declare con `-- reapply:`) en una transacción. Desde esta versión del script, en la misma transacción borra la fila correspondiente de `public.app_migrations`, así que no hace falta borrarla a mano. Ojo: si dejas la migración en el repositorio, el siguiente deploy la volverá a aplicar; revierte también el código o quítala antes de fusionar.
3. Límites: la reversa 019 no deshace la anonimización de `audit_log` ni el endurecimiento de privilegios; la 021 pierde las ofertas de rutina; la 022 pierde las decisiones adaptativas y los campos nuevos. Para recuperar esos datos, restaura el respaldo:

```bash
pg_restore --clean --if-exists -d "$SUPABASE_DB_URL" backups/dinovance-AAAAMMDD-HHMMSS.dump
```

   Restaurar sobrescribe los datos actuales: úsalo solo si de verdad lo necesitas.
