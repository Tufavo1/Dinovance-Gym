#!/usr/bin/env bash
# Pruebas de integración de la base contra una COPIA desechable de la base local de Supabase
# (contenedor Docker). Aplica todas las migraciones posteriores a la base a la copia, corre
# supabase/tests/*.sql, verifica TODAS las reversas y vuelve a aplicar y probar. La base local
# original no se toca y la copia se elimina al terminar (también si algo falla).
#
# - Un archivo rojo no detiene el resto: al final se listan todos los que fallaron y el script
#   termina con error. De cada fallo se muestra la salida COMPLETA de psql.
# - Antes de migrar carga supabase/tests/fixtures/*.pre.sql en la copia (sin rollback).
# - Nunca usa una cadena de conexión remota.
#
# Uso:  scripts/test-db.sh            (requiere `npm run db:start`)
#       MIGRATIONS_BASE=012 scripts/test-db.sh   (migraciones que ya trae la base copiada)
#       TEST_DB_BOOTSTRAP=1 scripts/test-db.sh   (CI: base Supabase recién creada, ver abajo)
#
# TEST_DB_BOOTSTRAP=1: si la base `postgres` del contenedor no tiene public.health_profiles (está
# vacía de nuestro esquema), carga primero supabase/tests/base/000_base_012.sql (esquema en la 012 +
# catálogo público, sin datos personales). Si ya tiene el esquema (la base local del dueño) no hace
# nada. Solo usar en CI o en un stack desechable: escribe en `postgres`.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
C="${SUPABASE_DB_CONTAINER:-supabase_db_dinovance-gym}"
DB="dinovance_test"
BASE="${MIGRATIONS_BASE:-012}"
MIG="$ROOT/supabase/migrations"
FAILED=()

psqlc() { docker exec -i "$C" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
cleanup() { psqlc -c "drop database if exists $DB" >/dev/null 2>&1; }
trap cleanup EXIT

# Ejecuta SQL (por stdin) en la copia. Si falla, muestra toda la salida y anota el fallo.
LAST_OUT=""
run_step() {
  local label="$1"; shift
  if LAST_OUT="$(psqlc -d "$DB" "$@" 2>&1)"; then
    printf '   ok  %s\n' "$label"
    return 0
  fi
  printf '   FALLA  %s\n%s\n' "$label" "$LAST_OUT" | sed 's/^/      /' >&2
  FAILED+=("$label")
  return 1
}

# Migraciones numeradas posteriores a la base, en orden (NNN_nombre.sql).
migrations() {
  local f n
  for f in "$MIG"/[0-9][0-9][0-9]_*.sql; do
    n="$(basename "$f")"
    [[ "${n%%_*}" > "$BASE" ]] && echo "$f"
  done
}

# Huella (md5 de pg_get_functiondef) de las funciones que una reversa NO debe regresar a versiones viejas.
SNAP_FNS="'log_workout','audit_row','purge_audit_log','invite_partner','my_partner','save_onboarding','import_my_workouts','respond_partner'"
snapshot_fns() {
  psqlc -d "$DB" -At -c "select p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ($SNAP_FNS) order by 1"
}
PRE026=""
PRE028=""
PRE031=""
PRE033=""
PRE034=""
# Funciones que la reversa de la 034 debe dejar idénticas a como estaban antes de aplicarla.
SNAP_FNS_034="'handle_new_user','publish_routine','invite_partner','my_partner','delete_my_account'"
snapshot_fns_034() {
  psqlc -d "$DB" -At -c "select p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ($SNAP_FNS_034) order by 1"
}
# Funciones que la reversa de la 031 debe dejar idénticas a como estaban antes de aplicarla.
SNAP_FNS_031="'_exercise_restrictions_for','save_routine','update_routine','log_workout','share_routine_with_partner','accept_routine_share','export_my_data','import_my_workouts'"
snapshot_fns_031() {
  psqlc -d "$DB" -At -c "select p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ($SNAP_FNS_031) order by 1"
}

apply_migrations() {
  local tag="$1" f
  for f in $(migrations); do
    # Antes de la 026 (primera pasada) se toma la huella para comprobar que su reversa no regresa funciones.
    [[ "$tag" == "1.ª pasada" && "$(basename "$f")" == 026_* ]] && PRE026="$(snapshot_fns)"
    [[ "$tag" == "1.ª pasada" && "$(basename "$f")" == 028_* ]] && PRE028="$(snapshot_fns)"
    [[ "$tag" == "1.ª pasada" && "$(basename "$f")" == 031_* ]] && PRE031="$(snapshot_fns_031)"
    [[ "$tag" == "1.ª pasada" && "$(basename "$f")" == 033_* ]] && PRE033="$(snapshot_fns_031)$(snapshot_fns)"
    [[ "$tag" == "1.ª pasada" && "$(basename "$f")" == 034_* ]] && PRE034="$(snapshot_fns_034)"
    run_step "$tag $(basename "$f")" --single-transaction -o /dev/null < "$f"
  done
}

run_tests() {
  local tag="$1" t
  for t in "$ROOT"/supabase/tests/*.sql; do
    run_step "$tag $(basename "$t")" -At < "$t" && grep -v '^NOTICE' <<< "$LAST_OUT" | tail -1 | sed 's/^/        /'
  done
}

# Base vacía (CI): construir el estado de la migración 012 una sola vez.
if [[ "${TEST_DB_BOOTSTRAP:-}" == "1" ]]; then
  has="$(psqlc -d postgres -At -c "select to_regclass('public.health_profiles') is not null")" || exit 1
  if [[ "$has" == "f" ]]; then
    echo "0/5 Base vacía: cargando el estado base de la migración 012…"
    if ! out="$(psqlc -d postgres -o /dev/null < "$ROOT/supabase/tests/base/000_base_012.sql" 2>&1)"; then
      echo "No se pudo cargar la base de la 012:" >&2; echo "$out" >&2; exit 1
    fi
  else
    echo "   (TEST_DB_BOOTSTRAP: la base ya tiene el esquema; no se carga nada)"
  fi
fi

echo "0/5 Reglas de seguridad: el SQL debe coincidir con contraindications.ts…"
node "$ROOT/scripts/build-safety-sql.mjs" --check >/dev/null 2>&1 || { echo "   FALLA  020_safety_validation.sql desactualizado" >&2; FAILED+=("safety --check"); }

echo "1/5 Copiando la base local a $DB…"
psqlc -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 1
psqlc -d "$DB" -c "drop schema public cascade" >/dev/null || exit 1
# Copia fiel (dueños y privilegios por defecto incluidos): se restaura como superusuario local.
if ! out="$(docker exec "$C" bash -c "set -o pipefail; pg_dump -U supabase_admin --schema=public --schema=auth --schema=extensions postgres \
      | psql -U supabase_admin -v ON_ERROR_STOP=1 -q -d $DB -o /dev/null" 2>&1)"; then
  echo "No se pudo copiar la base local:" >&2
  echo "$out" >&2
  exit 1
fi

# Datos previos a migrar (supabase/tests/fixtures/*.pre.sql): simulan filas escritas por versiones
# anteriores. Se cargan en la copia SIN rollback, antes de las migraciones.
shopt -s nullglob
fixtures=("$ROOT"/supabase/tests/fixtures/*.pre.sql)
shopt -u nullglob
if ((${#fixtures[@]})); then
  echo "   Cargando datos previos a migrar…"
  for f in "${fixtures[@]}"; do
    run_step "fixture $(basename "$f")" -o /dev/null < "$f"
  done
fi

echo "2/5 Aplicando migraciones posteriores a la $BASE (dos veces: deben ser idempotentes)…"
apply_migrations "1.ª pasada"
apply_migrations "2.ª pasada"

echo "3/5 Pruebas…"
run_tests "pruebas"

# 027 debe dejar la ficha con su equipo requerido (tras dos aplicaciones).
g="$(psqlc -d "$DB" -At -c "select required_gear::text from public.exercises where id = 'DV_Safety_Bar_Squat'")"
if [[ "$g" == "{barra_seguridad,rack}" ]]; then echo "   ok  027: DV_Safety_Bar_Squat con required_gear $g"
else echo "   FALLA  027: required_gear='$g'" >&2; FAILED+=("027 safety bar required_gear"); fi

echo "4/5 Reversas (de la más reciente a la más antigua)…"
for down in $(ls "$MIG"/down/[0-9][0-9][0-9]_*.down.sql | sort -r); do
  # Sustitución de proceso (no tubería): run_step corre en este shell y puede anotar el fallo.
  run_step "reversa $(basename "$down")" --single-transaction -o /dev/null < <(
    cat "$down"
    for f in $(grep -oP '^-- reapply: \K.*' "$down"); do printf '\n'; cat "$MIG/$f"; done
  )
  # La reversa de la 026 debe dejar log_workout, audit_row, purge_audit_log, invite_partner, my_partner y
  # save_onboarding idénticas a como estaban antes de aplicarla.
  if [[ "$(basename "$down")" == 027_* ]]; then
    n="$(psqlc -d "$DB" -At -c "select count(*) from public.exercises where id = 'DV_Safety_Bar_Squat'")"
    o="$(psqlc -d "$DB" -At -c "select count(*) from public.exercises")"
    if [[ "$n" == 0 && "$o" -gt 0 ]]; then echo "   ok  la reversa 027 quitó DV_Safety_Bar_Squat y dejó $o ejercicios"
    else echo "   FALLA  reversa 027: safety bar=$n, otros ejercicios=$o" >&2; FAILED+=("reversa 027 quita solo su fila"); fi
  fi
  # La reversa de la 028 debe dejar esas mismas funciones (audit_row, import_my_workouts, invite_partner,
  # respond_partner, my_partner...) idénticas a como estaban antes de aplicarla.
  if [[ "$(basename "$down")" == 028_* ]]; then
    post="$(snapshot_fns)"
    if [[ -n "$PRE028" && "$PRE028" == "$post" ]]; then
      echo "   ok  la reversa 028 restauró las funciones (md5 de $(wc -l <<< "$post") definiciones iguales)"
    else
      echo "   FALLA  la reversa 028 cambió funciones respecto a antes de la 028" >&2
      diff <(echo "$PRE028") <(echo "$post") >&2
      FAILED+=("reversa 028 conserva funciones")
    fi
  fi
  # La reversa de la 031 debe dejar las funciones que redefine idénticas a como estaban antes (030) y quitar sus 3 fichas.
  if [[ "$(basename "$down")" == 031_* ]]; then
    post="$(snapshot_fns_031)"
    if [[ -n "$PRE031" && "$PRE031" == "$post" ]]; then
      echo "   ok  la reversa 031 restauró las funciones (md5 de $(wc -l <<< "$post") definiciones iguales)"
    else
      echo "   FALLA  la reversa 031 cambió funciones respecto a antes de la 031" >&2
      diff <(echo "$PRE031") <(echo "$post") >&2
      FAILED+=("reversa 031 conserva funciones")
    fi
    n="$(psqlc -d "$DB" -At -c "select count(*) from public.exercises where id in ('DV_Wall_Ball_Thruster','DV_Football_Bar_Overhead_Press','DV_Football_Bar_Row')")"
    if [[ "$n" == 0 ]]; then echo "   ok  la reversa 031 quitó sus 3 ejercicios"
    else echo "   FALLA  reversa 031: quedaron $n ejercicios" >&2; FAILED+=("reversa 031 quita sus fichas"); fi
    n="$(psqlc -d "$DB" -At -c "select count(*) from public.exercises where id in ('Weighted_Pull_Ups','Ring_Dips','V-Bar_Pulldown','Front_Barbell_Squat','Rope_Climb','Natural_Glute_Ham_Raise','Barbell_Ab_Rollout') and review_status = 'verificado'")"
    if [[ "$n" == 0 ]]; then echo "   ok  la reversa 031 devolvió las fichas del dataset a pendiente_revision"
    else echo "   FALLA  reversa 031: $n fichas siguen verificadas" >&2; FAILED+=("reversa 031 des-cura fichas"); fi
    n="$(psqlc -d "$DB" -At -c "select (select count(*) from public.safety_rules where value like '%rope climb%') + (select count(*) from pg_proc where proname in ('audit_insert','_band','list_routine_publications')) + (select count(*) from pg_constraint where conname = 'audit_log_action_check' and pg_get_constraintdef(oid) like '%INSERT%')")"
    if [[ "$n" == 0 ]]; then echo "   ok  la reversa 031 quitó reglas de seguridad, funciones de auditoría y el CHECK ampliado"
    else echo "   FALLA  reversa 031: quedaron $n restos (safety_rules, audit_insert, _band, list_routine_publications, CHECK)" >&2; FAILED+=("reversa 031 restos"); fi
  fi
  # La reversa de la 033 debe dejar save_onboarding y export_my_data idénticas a como estaban antes (026 y 031) y quitar
  # la tabla, la columna y las funciones de consentimiento.
  if [[ "$(basename "$down")" == 033_* ]]; then
    post="$(snapshot_fns_031)$(snapshot_fns)"
    if [[ -n "$PRE033" && "$PRE033" == "$post" ]]; then
      echo "   ok  la reversa 033 restauró las funciones (md5 de definiciones iguales)"
    else
      echo "   FALLA  la reversa 033 cambió funciones respecto a antes de la 033" >&2
      diff <(echo "$PRE033") <(echo "$post") >&2
      FAILED+=("reversa 033 conserva funciones")
    fi
    n="$(psqlc -d "$DB" -At -c "select (select count(*) from pg_proc where proname in ('accept_privacy_policy','withdraw_health_consent','my_consent_status','_is_policy_version','_health_consent_before','_health_consent_after')) + (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'consent_health_version') + (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'consent_records')")"
    if [[ "$n" == 0 ]]; then echo "   ok  la reversa 033 quitó funciones, columna y tabla de consentimiento"
    else echo "   FALLA  reversa 033: quedaron $n restos" >&2; FAILED+=("reversa 033 restos"); fi
  fi
  # La reversa de la 034 debe dejar handle_new_user, publish_routine, invite_partner, my_partner y delete_my_account idénticas
  # a como estaban antes de aplicarla y quitar sus disparadores, tabla, restricciones y funciones nuevas.
  if [[ "$(basename "$down")" == 034_* ]]; then
    post="$(snapshot_fns_034)"
    if [[ -n "$PRE034" && "$PRE034" == "$post" ]]; then
      echo "   ok  la reversa 034 restauró las funciones (md5 de $(wc -l <<< "$post") definiciones iguales)"
    else
      echo "   FALLA  la reversa 034 cambió funciones respecto a antes de la 034" >&2
      diff <(echo "$PRE034") <(echo "$post") >&2
      FAILED+=("reversa 034 conserva funciones")
    fi
    n="$(psqlc -d "$DB" -At -c "select (select count(*) from pg_proc where proname in ('mask_email','_text_array_ok','scrub_new_user_metadata','_health_consent_guard')) + (select count(*) from pg_trigger where tgname in ('scrub_user_metadata','health_consent_guard','injury_consent_guard') and not tgisinternal) + (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'partner_invite_log') + (select count(*) from pg_constraint where conname like '%\_len\_check' and conrelid::regclass::text in ('profiles','health_profiles','injury_records','routines','fitness_goals','adaptation_decisions','exercise_load_settings','exercise_one_rm','exercise_preferences','exercise_ratings','load_recommendations','routine_exercises','set_logs') and conname in ('profiles_country_len_check','health_profiles_places_len_check','routines_goal_len_check','set_logs_exercise_id_len_check','injury_records_body_area_len_check')) + (case when has_table_privilege('authenticated', 'public.partner_links', 'INSERT') and has_table_privilege('authenticated', 'public.app_migrations', 'SELECT') then 0 else 1 end)")"
    if [[ "$n" == 0 ]]; then echo "   ok  la reversa 034 quitó disparadores, tabla, restricciones y funciones, y devolvió los privilegios"
    else echo "   FALLA  reversa 034: quedaron $n restos" >&2; FAILED+=("reversa 034 restos"); fi
  fi
  if [[ "$(basename "$down")" == 026_* ]]; then
    post="$(snapshot_fns)"
    if [[ -n "$PRE026" && "$PRE026" == "$post" ]]; then
      echo "   ok  la reversa 026 no regresó funciones (md5 de $(wc -l <<< "$post") definiciones iguales)"
    else
      echo "   FALLA  la reversa 026 cambió funciones respecto a antes de la 026" >&2
      diff <(echo "$PRE026") <(echo "$post") >&2
      FAILED+=("reversa 026 conserva funciones")
    fi
  fi
done
left="$(psqlc -d "$DB" -At -c "select string_agg(table_name, ', ') from information_schema.tables where table_schema = 'public' and table_name in ('muscles','movement_patterns','exercise_muscles','exercise_load_settings','load_recommendations','weekly_reports','fitness_goals','body_measurements','partner_links','audit_log')")"
if [[ -n "$left" ]]; then
  echo "   FALLA  la reversa dejó tablas nuevas: $left" >&2
  FAILED+=("reversa completa")
else
  echo "   ok  reversa completa. Series históricas conservadas: $(psqlc -d "$DB" -At -c "select count(*) from public.set_logs")"
fi

echo "5/5 Nueva aplicación tras la reversa y pruebas otra vez…"
apply_migrations "reaplicación"
run_tests "tras la reversa"

if ((${#FAILED[@]})); then
  echo >&2
  echo "FALLARON ${#FAILED[@]} paso(s):" >&2
  printf '  - %s\n' "${FAILED[@]}" >&2
  exit 1
fi
echo "Listo: todo en verde. La copia de prueba se elimina."
