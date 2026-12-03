-- Etapa 0 · Saneamiento: privilegios, auditoría sin datos sensibles, idempotencia de log_workout,
-- pareja sin enumeración de correos y guardado atómico del cuestionario.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/019_sanitation.down.sql
--
-- Compatibilidad: solo agrega o reemplaza funciones con la MISMA firma; ninguna tabla ni columna
-- cambia. La app desplegada sigue funcionando: anon no tenía filas visibles (todas las políticas son
-- "to authenticated"), y log_workout, invite_partner y my_partner devuelven los mismos tipos.
--
-- ATENCIÓN · modifica datos existentes: la sección 2 anonimiza en audit_log los valores ya copiados
-- de health_profiles, injury_records, body_metrics, body_measurements y profiles (UPDATE, sin
-- DELETE). En producción eso altera filas reales del historial y no se puede revertir.

-- =====================================================================================
-- 1. Privilegios mínimos de los roles de la API
-- =====================================================================================
-- La protección de las filas es RLS, pero:
--  - anon no necesita NINGÚN privilegio en public: la app no lee nada sin sesión (login y registro
--    usan Supabase Auth; el perfil lo crea el disparador handle_new_user, SECURITY DEFINER).
--  - TRUNCATE no respeta RLS (vaciaría la tabla de todas las personas); REFERENCES y TRIGGER no los
--    usa la app.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
-- EXECUTE por defecto a PUBLIC: las RPC tienen su GRANT explícito a authenticated; los disparadores
-- no necesitan EXECUTE para dispararse.
revoke execute on all functions in schema public from public;
revoke truncate, references, trigger on all tables in schema public from authenticated;
-- Catálogos (política "catalogo_lectura"), historial y registro de migraciones: solo lectura (o
-- nada) para la app. El historial lo escribe únicamente el disparador (SECURITY DEFINER).
do $$
declare
  t text;
begin
  for t in
    select distinct tablename from pg_policies where schemaname = 'public' and policyname = 'catalogo_lectura'
    union select 'audit_log' union select 'app_migrations'
  loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('revoke insert, update, delete on public.%I from authenticated', t);
    end if;
  end loop;
end;
$$;
-- Las vistas son de solo lectura para la app.
revoke insert, update, delete on public.set_history, public.exercise_times, public.end_reason_stats,
  public.exercise_catalog from authenticated;

-- Objetos que se creen después (las migraciones corren como postgres).
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
-- EXECUTE a PUBLIC es un privilegio por defecto GLOBAL de Postgres: solo se puede quitar en global.
-- Efecto (comprobado): las funciones que postgres cree en CUALQUIER esquema (también pg_temp) ya no
-- son ejecutables por PUBLIC; en public, authenticated sigue recibiendo EXECUTE por el privilegio
-- por defecto del esquema. Las migraciones siguen haciendo "revoke ... from public, anon" y su
-- "grant ... to authenticated" explícitos.
alter default privileges for role postgres revoke execute on functions from public;
-- Los privilegios por defecto de supabase_admin (rol de la plataforma) no los puede cambiar
-- postgres; ninguna migración crea objetos con ese rol.

-- =====================================================================================
-- 2. Historial de modificaciones (audit_log) sin copias de datos sensibles
-- =====================================================================================
-- En salud, lesiones, peso, medidas y datos personales del perfil solo se registran METADATOS:
-- operación, tabla, fila, fecha, quién y NOMBRES de las columnas cambiadas; nunca los valores.
-- En el resto (series, entrenamientos, cargas, metas) se conserva el valor anterior y el nuevo.
-- TG_ARGV[0] = columna con el dueño ('user_id', 'id') o 'workout' (dueño del entrenamiento).
-- TG_ARGV[1] = columna que identifica la fila.
-- TG_ARGV[2] (opcional) = 'meta' (solo metadatos) o lista de columnas sensibles separadas por comas:
--   esas columnas se quitan de old_data y new_data y sus NOMBRES (si cambiaron) quedan en
--   old_data.redacted_columns. El resto de columnas conserva su valor (corregir un registro).
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else null end;
  v_meta boolean := tg_nargs > 2 and tg_argv[2] = 'meta';
  v_cols text[] := case when tg_nargs > 2 and tg_argv[2] <> 'meta' then string_to_array(tg_argv[2], ',') end;
  v_owner uuid;
  v_changed jsonb;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  if tg_argv[0] = 'workout' then
    select user_id into v_owner from public.workout_logs where id = (v_old ->> 'workout_id')::uuid;
    -- El entrenamiento padre se borró en la misma sentencia (cascada). Por la API solo puede
    -- hacerlo su dueña (RLS), así que se atribuye a quien llama SOLO si es una petición de la app.
    if v_owner is null and current_setting('role', true) = 'authenticated' then
      v_owner := auth.uid();
    end if;
  else
    v_owner := (v_old ->> tg_argv[0])::uuid;
  end if;
  -- Sin una dueña que exista no se registra nada. Así, al borrar una cuenta, la cascada no vuelve
  -- a escribir su historial (que se borra por la clave foránea audit_log_owner_fkey) ni se atribuye
  -- a otra persona.
  if v_owner is null or not exists (select 1 from auth.users u where u.id = v_owner) then
    return coalesce(new, old);
  end if;
  if v_meta then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from jsonb_object_keys(v_old) as k
    where tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k);
    v_old := jsonb_build_object('redacted', true, 'changed_columns', v_changed);
    v_new := null;
  elsif v_cols is not null then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from unnest(v_cols) as k
    where v_old ? k and (tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k));
    v_old := (v_old - v_cols) || jsonb_build_object('redacted_columns', v_changed);
    v_new := v_new - v_cols;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_owner, auth.uid(), tg_table_name, (to_jsonb(old)) ->> tg_argv[1], tg_op, v_old, v_new);
  return coalesce(new, old);
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- Disparadores de las tablas sensibles: solo metadatos (las lesiones se auditan desde ahora).
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('health_profiles',   'user_id', 'user_id'),
      ('injury_records',    'user_id', 'id'),
      ('body_metrics',      'user_id', 'id'),
      ('body_measurements', 'user_id', 'id'),
      ('profiles',          'id',      'id')
    ) as x(tbl, owner_col, id_col)
  loop
    execute format('drop trigger if exists audit_%I on public.%I', t.tbl, t.tbl);
    execute format(
      'create trigger audit_%I after update or delete on public.%I for each row execute function public.audit_row(%L, %L, %L)',
      t.tbl, t.tbl, t.owner_col, t.id_col, 'meta'
    );
  end loop;
end;
$$;

-- Disparadores con ocultación POR COLUMNA: se conserva lo que sirve para corregir un registro
-- (repeticiones, cargas, fechas) y se quitan peso corporal, notas, estado declarado y molestias, y
-- los valores de las metas (pueden ser peso o medidas corporales).
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('set_logs',      'workout', 'id', 'bodyweight_kg,note'),
      ('workout_logs',  'user_id', 'id', 'readiness,fatigue,discomfort_areas,discomfort_note,notes'),
      ('fitness_goals', 'user_id', 'id', 'start_value,target_value')
    ) as x(tbl, owner_col, id_col, cols)
  loop
    execute format('drop trigger if exists audit_%I on public.%I', t.tbl, t.tbl);
    execute format(
      'create trigger audit_%I after update or delete on public.%I for each row execute function public.audit_row(%L, %L, %L)',
      t.tbl, t.tbl, t.owner_col, t.id_col, t.cols
    );
  end loop;
end;
$$;

-- Al borrar una cuenta se borra su historial (clave foránea con cascada, declarativa: no depende de
-- ningún disparador en el esquema auth). NOT VALID: no se comprueban filas antiguas de cuentas ya
-- borradas; ver "Retención del historial" en README.md para revisarlas y validar la restricción.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'audit_log_owner_fkey' and conrelid = 'public.audit_log'::regclass
  ) then
    alter table public.audit_log
      add constraint audit_log_owner_fkey foreign key (owner_id) references auth.users(id) on delete cascade not valid;
  end if;
end;
$$;

-- Limpieza de lo ya registrado: se reemplazan los VALORES por los nombres de las columnas
-- cambiadas. Solo esas cinco tablas y solo las filas aún sin anonimizar (idempotente).
update public.audit_log a
set old_data = jsonb_build_object(
      'redacted', true,
      'changed_columns', coalesce((
        select jsonb_agg(k order by k)
        from jsonb_object_keys(a.old_data) as k
        where a.action = 'DELETE' or (a.old_data -> k) is distinct from (a.new_data -> k)
      ), '[]'::jsonb)
    ),
    new_data = null
where a.table_name in ('health_profiles', 'injury_records', 'body_metrics', 'body_measurements', 'profiles')
  and not (a.old_data ? 'redacted');

-- Lo mismo por columna en series, entrenamientos y metas ya registrados (también filas sin dueño).
with cfg(tbl, cols) as (values
  ('set_logs',      array['bodyweight_kg', 'note']),
  ('workout_logs',  array['readiness', 'fatigue', 'discomfort_areas', 'discomfort_note', 'notes']),
  ('fitness_goals', array['start_value', 'target_value'])
)
update public.audit_log a
set old_data = (a.old_data - cfg.cols) || jsonb_build_object(
      'redacted_columns', coalesce(a.old_data -> 'redacted_columns', '[]'::jsonb) || coalesce((
        select jsonb_agg(k order by k) from unnest(cfg.cols) as k
        where a.old_data ? k and (a.action = 'DELETE' or (a.old_data -> k) is distinct from (a.new_data -> k))
      ), '[]'::jsonb)),
    new_data = case when a.new_data is null then null else a.new_data - cfg.cols end
from cfg
where a.table_name = cfg.tbl
  and (a.old_data ?| cfg.cols or coalesce(a.new_data ?| cfg.cols, false));

-- Retención: borra las entradas más antiguas que p_keep (por defecto 13 meses). NO está
-- programada: la ejecuta a mano un administrador (ver "Retención del historial" en README.md). Nunca la app.
create or replace function public.purge_audit_log(p_keep interval default interval '13 months')
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted bigint;
begin
  if p_keep is null or p_keep < interval '30 days' then
    raise exception 'La retención mínima es de 30 días' using errcode = '22023';
  end if;
  delete from public.audit_log where changed_at < now() - p_keep;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.purge_audit_log(interval) from public, anon, authenticated;

-- =====================================================================================
-- 3. log_workout: idempotente también ante dos envíos simultáneos del mismo client_id
-- =====================================================================================
-- Igual que en la 015, salvo el insert: ON CONFLICT sobre (user_id, client_id) devuelve el id del
-- entrenamiento que ya se guardó en lugar de fallar con 23505.
create or replace function public.log_workout(p_workout jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_set jsonb;
  v_rating jsonb;
  v_client uuid := nullif(p_workout ->> 'client_id', '')::uuid;
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
  v_unit text;
  v_kind text;
  v_value numeric;
  v_kg numeric;
  v_rir smallint;
  v_rpe numeric;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if v_started > now() + interval '1 day' then
    raise exception 'La fecha del entrenamiento está en el futuro' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  -- Idempotencia: si este entrenamiento ya se guardó, se devuelve el mismo id sin duplicar nada.
  if v_client is not null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is not null then
      return v_id;
    end if;
  end if;

  insert into public.workout_logs (
    routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes, paused_s,
    ended_early, end_reasons, end_note, exercises_planned, exercises_done, skipped_exercises,
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source
  )
  values (
    nullif(p_workout ->> 'routine_day_id', '')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), ''),
    least(43200, greatest(0, coalesce(nullif(p_workout ->> 'paused_s', '')::int, 0))),
    coalesce((p_workout ->> 'ended_early')::boolean, false),
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'end_reasons')), '{}'),
    nullif(left(p_workout ->> 'end_note', 300), ''),
    nullif(p_workout ->> 'exercises_planned', '')::smallint,
    nullif(p_workout ->> 'exercises_done', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'skipped_exercises')), '{}'),
    v_client,
    nullif(p_workout ->> 'readiness', '')::smallint,
    nullif(p_workout ->> 'fatigue', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'discomfort_areas')), '{}'),
    nullif(left(p_workout ->> 'discomfort_note', 300), ''),
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end
  )
  -- Colisión: otro envío del MISMO entrenamiento ganó la carrera después de la comprobación previa.
  -- No se inserta nada y se devuelve el id del que ya está guardado (sin error 23505).
  on conflict (user_id, client_id) where client_id is not null do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is null then
      raise exception 'No se pudo registrar el entrenamiento' using errcode = '40001';
    end if;
    return v_id;
  end if;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    v_unit := coalesce(nullif(v_set ->> 'load_unit', ''), 'kg');
    v_kind := coalesce(nullif(v_set ->> 'load_kind', ''), 'total');
    -- Compatibilidad: las versiones anteriores de la app solo envían weight_kg.
    v_value := coalesce(nullif(v_set ->> 'load_value', '')::numeric, nullif(v_set ->> 'weight_kg', '')::numeric);
    if v_unit not in ('kg', 'lb', 'nivel', 'placas', 'otro') then
      raise exception 'Unidad de carga no válida: %', v_unit using errcode = '22023';
    end if;
    if v_kind not in ('total', 'por_lado', 'corporal', 'lastre', 'asistido') then
      raise exception 'Tipo de carga no válido: %', v_kind using errcode = '22023';
    end if;
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      v_kg,
      v_rir,
      v_rpe,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint,
      v_value,
      v_unit,
      nullif(left(v_set ->> 'unit_label', 20), ''),
      v_kind,
      nullif(v_set ->> 'bodyweight_kg', '')::numeric,
      nullif(left(v_set ->> 'note', 200), '')
    );
  end loop;

  for v_rating in select value from jsonb_array_elements(coalesce(p_workout -> 'ratings', '[]'::jsonb)) loop
    insert into public.exercise_ratings (workout_id, exercise_id, rating)
    values (v_id, v_rating ->> 'exercise_id', (v_rating ->> 'rating')::smallint)
    on conflict (workout_id, exercise_id) do update set rating = excluded.rating;
  end loop;

  -- Tonelaje: solo series con equivalencia real en kilos (kg o lb). Las de nivel/placa no suman.
  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- =====================================================================================
-- 4. Pareja: sin enumeración de correos ni datos antes de aceptar
-- =====================================================================================
-- Misma respuesta (un id) exista o no una cuenta libre con ese correo: la invitación solo se crea
-- si existe y ninguna de las dos tiene vínculo. Los únicos errores dependen de quien invita (sin
-- sesión, su propio correo, ya tiene un vínculo). Firma sin cambios.
create or replace function public.invite_partner(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_other uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_email = '' or char_length(v_email) > 254 then
    raise exception 'Correo no válido' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users where id = v_me and lower(email) = v_email) then
    raise exception 'No puedes vincularte contigo' using errcode = '22023';
  end if;
  if exists (select 1 from public.partner_links where v_me in (requester_id, partner_id)) then
    raise exception 'Ya tienes un vínculo de pareja' using errcode = '23505';
  end if;
  select id into v_other from auth.users where lower(email) = v_email limit 1;
  if v_other is null or exists (select 1 from public.partner_links where v_other in (requester_id, partner_id)) then
    return gen_random_uuid();
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other) returning id into v_id;
  return v_id;
end;
$$;

-- Mientras la invitación que YO envié está pendiente no se revela quién es la otra persona (ni su
-- nombre ni su id). Quien recibe la invitación sí ve el nombre de quien invita. Firma sin cambios.
create or replace function public.my_partner()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then null
      when l.requester_id = auth.uid() then l.partner_id
      else l.requester_id
    end,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then 'Invitación pendiente'
      else coalesce(nullif(p.full_name, ''), 'Tu pareja')
    end,
    l.status,
    l.requester_id = auth.uid(),
    case when l.requester_id = auth.uid() then l.requester_shares_stats else l.partner_shares_stats end,
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  where auth.uid() in (l.requester_id, l.partner_id);
$$;

-- Lectura directa de la tabla (API REST): sin la columna partner_id. Quien invita no puede saber
-- por la tabla a quién invitó mientras no acepte; nombres e ids salen solo de my_partner(). La
-- cancelación sigue siendo un DELETE por id (RLS "vinculo_borrar").
revoke select on public.partner_links from authenticated;
grant select (id, requester_id, status, requester_shares_stats, partner_shares_stats, created_at, accepted_at)
  on public.partner_links to authenticated;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.my_partner() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.my_partner() to authenticated;

-- =====================================================================================
-- 5. Cuestionario de salud: guardado atómico (perfil de salud + lesiones en una transacción)
-- =====================================================================================
-- SECURITY INVOKER: RLS sigue aplicando ("propio"). El dueño es SIEMPRE auth.uid(); cualquier
-- user_id del payload se ignora. Las claves ausentes de p_health no se tocan al actualizar (igual
-- que el upsert de PostgREST que reemplaza).
--
-- Contrato:
--   save_onboarding(p_health jsonb, p_injuries jsonb default null) returns void
--   p_health   objeto con columnas de health_profiles (salvo user_id y consent_at, que fija el
--              servidor). Tipos: texto o null; listas de textos (máx. 30, cada uno <= 100);
--              place_equipment, strength_marks y muscle_frequency objetos; days_per_week y
--              session_minutes números; booleanos para has_medical_condition y consent_health_data.
--   p_injuries null u omitido: NO toca las lesiones guardadas. Una lista (aunque sea vacía)
--              REEMPLAZA la lista completa: máx. 30 de {body_area, kind, status, year, description};
--              year entero entre 1950 y el año actual o null; description <= 300.
--   Errores: 42501 sin sesión; 22023 tipos o tamaños no válidos; 22P02 número mal formado;
--            23514 valores fuera de los permitidos (CHECK); 23503 zona corporal inexistente.
--   consent_health_data: se guarda lo que envía la app (hoy siempre true). Decisión pendiente del
--   propietario: exigir true para guardar datos de salud.
create or replace function public.save_onboarding(p_health jsonb, p_injuries jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_type text;
  v_inj jsonb;
  v_year numeric;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_health is null or jsonb_typeof(p_health) <> 'object' or pg_column_size(p_health) > 20000 then
    raise exception 'Cuestionario no válido' using errcode = '22023';
  end if;
  if p_injuries is not null and (jsonb_typeof(p_injuries) <> 'array' or jsonb_array_length(p_injuries) > 30) then
    raise exception 'Lista de lesiones no válida' using errcode = '22023';
  end if;

  -- Tipos de cada campo (null siempre se acepta; los CHECK de la tabla validan los valores).
  for v_key, v_type in
    select * from (values
      ('experience', 'string'), ('days_per_week', 'number'), ('session_minutes', 'number'),
      ('places', 'array'), ('goal', 'string'), ('secondary_goals', 'array'), ('focus_areas', 'array'),
      ('goal_detail', 'string'), ('sports', 'array'), ('training_styles', 'array'),
      ('training_styles_other', 'string'), ('place_equipment', 'object'), ('last_trained', 'string'),
      ('past_activities', 'array'), ('activity_level', 'string'), ('sleep_hours', 'string'),
      ('pregnancy_status', 'string'), ('training_approach', 'string'), ('nutrition_phase', 'string'),
      ('stress_level', 'string'), ('strength_marks', 'object'), ('muscle_frequency', 'object'),
      ('has_medical_condition', 'boolean'), ('medical_notes', 'string'), ('consent_health_data', 'boolean')
    ) as x(k, t)
  loop
    if jsonb_typeof(p_health -> v_key) not in (v_type, 'null') then
      raise exception 'Campo no válido: %', v_key using errcode = '22023';
    end if;
    if v_type = 'array' and jsonb_typeof(p_health -> v_key) = 'array' and (
      jsonb_array_length(p_health -> v_key) > 30
      or exists (
        select 1 from jsonb_array_elements(p_health -> v_key) as e
        where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 100
      )
    ) then
      raise exception 'Lista no válida: %', v_key using errcode = '22023';
    end if;
  end loop;
  if pg_column_size(p_health -> 'place_equipment') > 8000 then
    raise exception 'Equipamiento no válido' using errcode = '22023';
  end if;

  insert into public.health_profiles as h (
    user_id, experience, days_per_week, session_minutes, places, goal, secondary_goals, focus_areas,
    goal_detail, sports, training_styles, training_styles_other, place_equipment, last_trained,
    past_activities, activity_level, sleep_hours, pregnancy_status, training_approach, nutrition_phase,
    stress_level, strength_marks, muscle_frequency, has_medical_condition, medical_notes,
    consent_health_data, consent_at
  )
  values (
    v_me,
    p_health ->> 'experience',
    (p_health ->> 'days_per_week')::smallint,
    (p_health ->> 'session_minutes')::smallint,
    array(select jsonb_array_elements_text(coalesce(p_health -> 'places', '[]'))),
    p_health ->> 'goal',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'secondary_goals', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'focus_areas', '[]'))),
    p_health ->> 'goal_detail',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'sports', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'training_styles', '[]'))),
    p_health ->> 'training_styles_other',
    coalesce(nullif(p_health -> 'place_equipment', 'null'), '{}'::jsonb),
    p_health ->> 'last_trained',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'past_activities', '[]'))),
    p_health ->> 'activity_level',
    p_health ->> 'sleep_hours',
    coalesce(p_health ->> 'pregnancy_status', 'no'),
    p_health ->> 'training_approach',
    p_health ->> 'nutrition_phase',
    p_health ->> 'stress_level',
    coalesce(nullif(p_health -> 'strength_marks', 'null'), '{}'::jsonb),
    coalesce(nullif(p_health -> 'muscle_frequency', 'null'), '{}'::jsonb),
    coalesce((p_health ->> 'has_medical_condition')::boolean, false),
    p_health ->> 'medical_notes',
    coalesce((p_health ->> 'consent_health_data')::boolean, false),
    now()
  )
  on conflict (user_id) do update set
    experience            = case when p_health ? 'experience' then excluded.experience else h.experience end,
    days_per_week         = case when p_health ? 'days_per_week' then excluded.days_per_week else h.days_per_week end,
    session_minutes       = case when p_health ? 'session_minutes' then excluded.session_minutes else h.session_minutes end,
    places                = case when p_health ? 'places' then excluded.places else h.places end,
    goal                  = case when p_health ? 'goal' then excluded.goal else h.goal end,
    secondary_goals       = case when p_health ? 'secondary_goals' then excluded.secondary_goals else h.secondary_goals end,
    focus_areas           = case when p_health ? 'focus_areas' then excluded.focus_areas else h.focus_areas end,
    goal_detail           = case when p_health ? 'goal_detail' then excluded.goal_detail else h.goal_detail end,
    sports                = case when p_health ? 'sports' then excluded.sports else h.sports end,
    training_styles       = case when p_health ? 'training_styles' then excluded.training_styles else h.training_styles end,
    training_styles_other = case when p_health ? 'training_styles_other' then excluded.training_styles_other else h.training_styles_other end,
    place_equipment       = case when p_health ? 'place_equipment' then excluded.place_equipment else h.place_equipment end,
    last_trained          = case when p_health ? 'last_trained' then excluded.last_trained else h.last_trained end,
    past_activities       = case when p_health ? 'past_activities' then excluded.past_activities else h.past_activities end,
    activity_level        = case when p_health ? 'activity_level' then excluded.activity_level else h.activity_level end,
    sleep_hours           = case when p_health ? 'sleep_hours' then excluded.sleep_hours else h.sleep_hours end,
    pregnancy_status      = case when p_health ? 'pregnancy_status' then excluded.pregnancy_status else h.pregnancy_status end,
    training_approach     = case when p_health ? 'training_approach' then excluded.training_approach else h.training_approach end,
    nutrition_phase       = case when p_health ? 'nutrition_phase' then excluded.nutrition_phase else h.nutrition_phase end,
    stress_level          = case when p_health ? 'stress_level' then excluded.stress_level else h.stress_level end,
    strength_marks        = case when p_health ? 'strength_marks' then excluded.strength_marks else h.strength_marks end,
    muscle_frequency      = case when p_health ? 'muscle_frequency' then excluded.muscle_frequency else h.muscle_frequency end,
    has_medical_condition = case when p_health ? 'has_medical_condition' then excluded.has_medical_condition else h.has_medical_condition end,
    medical_notes         = case when p_health ? 'medical_notes' then excluded.medical_notes else h.medical_notes end,
    consent_health_data   = case when p_health ? 'consent_health_data' then excluded.consent_health_data else h.consent_health_data end,
    consent_at            = excluded.consent_at;

  -- Lesiones y cirugías: sin lista no se tocan; con lista se reemplaza completa.
  if p_injuries is null then
    return;
  end if;
  for v_inj in select value from jsonb_array_elements(p_injuries) loop
    if jsonb_typeof(v_inj) <> 'object'
       or jsonb_typeof(v_inj -> 'body_area') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'kind') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'status') not in ('string', 'null')
       or jsonb_typeof(v_inj -> 'year') not in ('number', 'null')
       or jsonb_typeof(v_inj -> 'description') not in ('string', 'null')
       or char_length(v_inj ->> 'description') > 300 then
      raise exception 'Lesión no válida' using errcode = '22023';
    end if;
    v_year := (v_inj ->> 'year')::numeric;
    if v_year is not null and (v_year <> trunc(v_year) or v_year < 1950 or v_year > extract(year from now())) then
      raise exception 'Año de la lesión no válido' using errcode = '22023';
    end if;
  end loop;
  delete from public.injury_records where user_id = v_me;
  insert into public.injury_records (user_id, body_area, kind, status, year, description)
  select v_me, i ->> 'body_area', i ->> 'kind', coalesce(i ->> 'status', 'activa'),
         (i ->> 'year')::smallint, nullif(trim(i ->> 'description'), '')
  from jsonb_array_elements(p_injuries) as i;
end;
$$;

revoke all on function public.save_onboarding(jsonb, jsonb) from public, anon;
grant execute on function public.save_onboarding(jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
