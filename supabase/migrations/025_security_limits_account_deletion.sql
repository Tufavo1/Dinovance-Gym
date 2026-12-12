-- Seguridad y datos (auditoría): límites de tamaño, ventana de fechas, tope de importación, borrado de
-- cuenta y purga programada del historial. Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/025_security_limits_account_deletion.down.sql
--
--  1. CHECK de longitud en profiles.full_name (<= 120) y phone (<= 30). (set_logs.reps y weight_kg ya tienen
--     un tope MÁS estricto desde la 006, set_logs_ranges_check: reps <= 200 y weight_kg <= 1000; no se
--     agrega otro.) Se agregan como NOT VALID (no tocan filas existentes, así no se rompe
--     producción si hubiera alguna fuera de rango) y luego se intenta VALIDATE: si hay filas fuera de rango,
--     la migración NO falla, emite un NOTICE con el nombre de la restricción y queda NOT VALID (se aplica a
--     toda fila nueva o modificada). Para limpiar y validar: corregir esas filas y
--     `alter table <tabla> validate constraint <nombre>;`.
--  2. handle_new_user trunca la metadata del registro (nombre 120, teléfono 30) en vez de fallar.
--     Fecha de nacimiento: la edad (14 a 100 años, igual que el cliente) depende de la fecha actual, así que
--     no puede ser un CHECK (no es inmutable). La valida el disparador profiles_birth_date_check al insertar
--     o cambiar birth_date (22023, mensaje claro). No toca filas existentes ni otras actualizaciones del
--     perfil. Si un registro trae una fecha fuera de rango, handle_new_user crea el perfil vacío (ya lo hacía
--     ante cualquier dato mal formado).
--  3. log_workout rechaza started_at de hace más de 180 días (la importación queda exenta mediante la
--     bandera local 'dinovance.importing', que fija import_my_workouts dentro de su transacción).
--     Si falta finished_at ya se usaba now() del servidor (se conserva).
--  4. import_my_workouts rechaza cargas de más de 5 MB.
--  5. delete_my_account(): derecho de supresión. Borra auth.users de quien llama (la cascada existente
--     borra perfil, salud, rutinas, entrenamientos, mensajes, vínculo de pareja, ejercicios propios...).
--     DECISIÓN sobre ejercicios propios que usa la pareja (la FK sin cascada los bloquearía): se TRASPASAN a
--     la persona que los usa: owner_id = esa persona, visibilidad 'personal', SIN imágenes (las fotos están
--     bajo el prefijo del uid que se borra), y se renombran con " (traspasado)" si chocan de nombre. Así a la
--     pareja no se le rompe ninguna rutina ni historial, y no queda ningún dato del usuario borrado salvo el
--     nombre/instrucciones del ejercicio, que ya compartió. Los ejercicios que nadie más usa se borran.
--     El traspaso IGNORA a propósito el tope de 200 ejercicios propios de la persona que hereda: conservar
--     los datos de la pareja (rutinas e historial que usan el ejercicio) prima sobre el tope.
--     Las FOTOS de Storage no se pueden borrar de forma fiable desde SQL: las borra el cliente
--     (AccountService.deleteAccount) ANTES de llamar a esta función.
--  6. purge_audit_log: si la extensión pg_cron está disponible, se programa la purga mensual
--     (día 1, 04:00 UTC); si no, NOTICE y hay que habilitar pg_cron o ejecutarla a mano
--     (select public.purge_audit_log();). Nunca hace fallar la migración.

-- ---------- 1. Restricciones (NOT VALID + intento de validar) ----------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('profiles', 'profiles_full_name_len_check', 'full_name is null or char_length(full_name) <= 120'),
      ('profiles', 'profiles_phone_len_check',     'phone is null or char_length(phone) <= 30')
    ) as x(tbl, name, expr)
  loop
    if not exists (
      select 1 from pg_constraint where conname = c.name and conrelid = ('public.' || c.tbl)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.name, c.expr);
    end if;
    if exists (
      select 1 from pg_constraint
      where conname = c.name and conrelid = ('public.' || c.tbl)::regclass and not convalidated
    ) then
      begin
        execute format('alter table public.%I validate constraint %I', c.tbl, c.name);
      exception when others then
        raise notice 'La restricción public.%.% queda NOT VALID: hay filas existentes fuera de rango (%). Corrígelas y ejecuta ALTER TABLE ... VALIDATE CONSTRAINT.', c.tbl, c.name, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

-- ---------- 2. handle_new_user: acota la metadata del registro ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.profiles (id, full_name, phone, birth_date, gender, weight_kg, height_cm, country)
    values (
      new.id,
      nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 120), ''),
      nullif(left(btrim(new.raw_user_meta_data ->> 'phone'), 30), ''),
      nullif(new.raw_user_meta_data ->> 'birth_date', '')::date,
      nullif(new.raw_user_meta_data ->> 'gender', ''),
      nullif(new.raw_user_meta_data ->> 'weight_kg', '')::numeric,
      nullif(new.raw_user_meta_data ->> 'height_cm', '')::numeric,
      nullif(left(btrim(new.raw_user_meta_data ->> 'country'), 60), '')
    );
  exception when others then
    insert into public.profiles (id) values (new.id);
  end;
  return new;
end;
$$;

-- Edad de 14 a 100 años en profiles.birth_date (validada al guardar, no con CHECK).
create or replace function public.profiles_birth_date_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_age integer;
begin
  if new.birth_date is not null and (tg_op = 'INSERT' or new.birth_date is distinct from old.birth_date) then
    v_age := extract(year from age(current_date, new.birth_date))::integer;
    if new.birth_date > current_date or v_age < 14 or v_age > 100 then
      raise exception 'La fecha de nacimiento no es válida: la edad debe estar entre 14 y 100 años'
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_birth_date_check() from public, anon, authenticated;
drop trigger if exists profiles_birth_date_check on public.profiles;
create trigger profiles_birth_date_check
  before insert or update of birth_date on public.profiles
  for each row execute function public.profiles_birth_date_check();

-- ---------- 3. log_workout: ventana de 180 días ----------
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
  v_set_kind text;
  v_shortfall text;
  v_discomfort smallint;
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
  -- Entrenamientos de más de 180 días no se registran desde la app (suelen ser un reloj mal puesto o datos
  -- corruptos). La importación de respaldos (import_my_workouts) activa la bandera local de transacción
  -- 'dinovance.importing' y queda exenta; un cliente no puede fijarla.
  if v_started < now() - interval '180 days'
     and coalesce(current_setting('dinovance.importing', true), '') <> 'on' then
    raise exception 'El entrenamiento es de hace más de 180 días: usa la importación de respaldos'
      using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  -- discomfort_score (0-10): se valida antes de escribir nada.
  v_discomfort := nullif(p_workout ->> 'discomfort_score', '')::smallint;
  if v_discomfort is not null and v_discomfort not between 0 and 10 then
    raise exception 'Molestia no válida (0-10)' using errcode = '22023';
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
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source, discomfort_score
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
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end,
    v_discomfort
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
    v_set_kind := coalesce(nullif(v_set ->> 'set_kind', ''), 'efectiva');
    v_shortfall := nullif(v_set ->> 'shortfall_reason', '');
    if v_set_kind not in ('aproximacion', 'efectiva', 'top', 'backoff', 'drop') then
      raise exception 'Tipo de serie no válido: %', v_set_kind using errcode = '22023';
    end if;
    if v_shortfall is not null and v_shortfall not in ('fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo') then
      raise exception 'Motivo de serie incompleta no válido: %', v_shortfall using errcode = '22023';
    end if;
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note, set_kind, shortfall_reason)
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
      nullif(left(v_set ->> 'note', 200), ''),
      v_set_kind,
      v_shortfall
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
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3
                      and s.set_kind in ('efectiva', 'top', 'backoff')),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- ---------- 4. import_my_workouts: tope de tamaño ----------
create or replace function public.import_my_workouts(p_workouts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_w jsonb;
  v_client uuid;
  v_day uuid;
  v_imported int := 0;
  v_skipped int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_workouts) <> 'array' or jsonb_array_length(p_workouts) > 2000 then
    raise exception 'Se esperaba una lista de hasta 2000 entrenamientos' using errcode = '22023';
  end if;
  if octet_length(p_workouts::text) > 5 * 1024 * 1024 then
    raise exception 'El archivo de importación supera el máximo de 5 MB' using errcode = '22023';
  end if;

  -- Bandera local de la transacción: log_workout no aplica aquí la ventana de 180 días.
  perform set_config('dinovance.importing', 'on', true);

  for v_w in select value from jsonb_array_elements(p_workouts) loop
    v_n := v_n + 1;
    begin
      -- Sin client_id se deriva uno estable de la fecha de inicio: importar dos veces no duplica.
      v_client := coalesce(
        nullif(v_w ->> 'client_id', '')::uuid,
        md5('dinovance-import:' || (v_w ->> 'started_at'))::uuid
      );
      if exists (select 1 from public.workout_logs where user_id = auth.uid() and (client_id = v_client or id = v_client)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      -- El día de rutina solo se conserva si es de una rutina propia que aún existe.
      v_day := nullif(v_w ->> 'routine_day_id', '')::uuid;
      if v_day is not null and not exists (
        select 1 from public.routine_days d join public.routines r on r.id = d.routine_id
        where d.id = v_day and r.user_id = auth.uid()
      ) then
        v_day := null;
      end if;
      perform public.log_workout(
        v_w || jsonb_build_object('client_id', v_client, 'routine_day_id', v_day, 'source', 'importado')
      );
      v_imported := v_imported + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at', 'error', sqlerrm);
    end;
  end loop;

  perform set_config('dinovance.importing', 'off', true);
  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

-- ---------- 5. Borrado de cuenta ----------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r record;
  v_name text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;

  -- Ejercicios propios que usa otra persona (la pareja): se traspasan a quien los usa.
  for r in
    select e.id, e.name, h.user_id as heir
    from public.exercises e
    cross join lateral (
      select u.user_id from public._exercise_usage(e.id) u
      where u.user_id <> v_me
      order by u.user_id::text
      limit 1
    ) h
    where e.owner_id = v_me
  loop
    v_name := r.name;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado)';
    end if;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado ' || substr(md5(r.id), 1, 4) || ')';
    end if;
    update public.exercises
    set owner_id = r.heir, visibility = 'personal', images = '{}', name = v_name
    where id = r.id;
  end loop;

  -- Orden explícito: las claves foráneas hacia exercises no tienen cascada, y en la cascada de auth.users la
  -- fila del ejercicio podría borrarse antes que las rutinas o series que lo usan. Se quita primero lo que
  -- referencia a mis ejercicios (rutinas, entrenamientos con sus series, calificaciones, preferencias)...
  delete from public.workout_logs where user_id = v_me;
  delete from public.exercise_ratings where user_id = v_me;
  delete from public.routines where user_id = v_me;
  delete from public.exercise_preferences where user_id = v_me;
  -- ...luego mis ejercicios propios que quedan (los que usa otra persona ya se traspasaron)...
  delete from public.exercises where owner_id = v_me;
  -- ...y la cascada de claves foráneas borra el resto (perfil, salud, mensajes, vínculo de pareja...).
  delete from auth.users where id = v_me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- 6. Purga mensual del historial (pg_cron, si existe) ----------
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron no está disponible: la purga del historial NO está programada. Habilítala (Dashboard > Database > Extensions) y vuelve a ejecutar esta migración, o ejecuta a mano: select public.purge_audit_log();';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'dinovance-purge-audit-log';
    perform cron.schedule('dinovance-purge-audit-log', '0 4 1 * *', 'select public.purge_audit_log()');
  exception when others then
    raise notice 'No se pudo programar la purga con pg_cron (%): habilítalo y vuelve a ejecutar esta migración, o ejecuta a mano: select public.purge_audit_log();', sqlerrm;
  end;
end;
$$;

notify pgrst, 'reload schema';
