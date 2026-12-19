-- Pruebas de las RPC de rendimiento (migración 029), con DATOS SINTÉTICOS. Todo corre en una transacción
-- que termina en ROLLBACK: no deja nada en la base.
--   1. Permisos: anon y sin sesión no pueden usarlas.
--   2. exercise_recent_sessions: últimas n sesiones por ejercicio, sesiones abiertas fuera, aislamiento por RLS.
--   3. performed_exercise_ids.
--   4. store_recommendations: lote, no reescribe lo ya decidido, ignora user_id ajeno, aislamiento.
--   5. export_my_data: sin claves nulas y con el mismo contenido útil.
--   6. catalog_fingerprint: estable y sensible a cambios del catálogo.
--   7. Índices de claves foráneas.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'perf.' || x.n || '@example.test', jsonb_build_object('full_name', 'Perf ' || x.n)
from (values ('a9', 'ana'), ('b9', 'beto')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Perf ' || x.n
from (values ('a9', 'ana'), ('b9', 'beto')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;

-- Ana: 12 entrenamientos terminados de Leg_Press (2 series cada uno, una con motivo de serie corta) y 1 sin terminar.
insert into public.workout_logs (id, user_id, started_at, finished_at)
select ('00000000-0000-4000-a000-00000009' || lpad(g::text, 4, '0'))::uuid, '00000000-0000-4000-a000-0000000000a9',
       now() - make_interval(days => 40 - g * 3), now() - make_interval(days => 40 - g * 3) + interval '1 hour'
from generate_series(1, 12) g;
insert into public.workout_logs (id, user_id, started_at, finished_at)
values ('00000000-0000-4000-a000-000000090099', '00000000-0000-4000-a000-0000000000a9', now() - interval '1 hour', null);
insert into public.set_logs (workout_id, exercise_id, set_number, reps, load_value, load_unit, weight_kg, rir)
select ('00000000-0000-4000-a000-00000009' || lpad(g::text, 4, '0'))::uuid, 'Leg_Press', s, 8, 100 + g, 'kg', 100 + g, null
from generate_series(1, 12) g, generate_series(1, 2) s;
update public.set_logs set set_kind = 'top', shortfall_reason = 'fatiga'
where workout_id = '00000000-0000-4000-a000-000000090012' and set_number = 2;
insert into public.set_logs (workout_id, exercise_id, set_number, reps, load_value, load_unit, weight_kg)
values ('00000000-0000-4000-a000-000000090099', 'Leg_Press', 1, 8, 999, 'kg', 999);
-- Beto: un entrenamiento propio con otro ejercicio.
insert into public.workout_logs (id, user_id, started_at, finished_at)
values ('00000000-0000-4000-a000-0000000900b1', '00000000-0000-4000-a000-0000000000b9', now() - interval '2 days', now() - interval '1 day');
insert into public.set_logs (workout_id, exercise_id, set_number, reps, load_value, load_unit, weight_kg)
values ('00000000-0000-4000-a000-0000000900b1', 'Hack_Squat', 1, 10, 50, 'kg', 50);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;

grant execute on all functions in schema pg_temp to authenticated, anon;

-- ---------- 1. Permisos ----------
select pg_temp.anonimo();
do $$
declare v text; q text;
begin
  foreach q in array array[
    'select public.catalog_fingerprint()',
    'select * from public.exercise_recent_sessions(array[''Leg_Press''], 8)',
    'select * from public.performed_exercise_ids()',
    'select public.store_recommendations(''[]'')'
  ] loop
    v := pg_temp.intenta(q);
    if v not like '42501%' then raise exception 'anon pudo ejecutar % -> %', q, v; end if;
  end loop;
end;
$$;
reset role;

-- Sin sesión (rol authenticated sin sub): 42501.
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  if pg_temp.intenta('select * from public.exercise_recent_sessions(array[''Leg_Press''], 8)') not like '42501%' then
    raise exception 'exercise_recent_sessions sin sesión no falló con 42501';
  end if;
end;
$$;
reset role;

-- ---------- 2. exercise_recent_sessions ----------
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
do $$
declare
  v_rows int; v_sessions int; v_newest timestamptz; v_oldest timestamptz; v_open int; v_special int;
begin
  select count(*), count(distinct workout_id), max(started_at), min(started_at)
    into v_rows, v_sessions, v_newest, v_oldest
  from public.exercise_recent_sessions(array['Leg_Press'], 8);
  if v_sessions <> 8 or v_rows <> 16 then
    raise exception 'Se esperaban 8 sesiones y 16 series, hay % y %', v_sessions, v_rows;
  end if;
  select count(*) into v_open from public.exercise_recent_sessions(array['Leg_Press'], 8)
   where workout_id = '00000000-0000-4000-a000-000000090099';
  if v_open <> 0 then raise exception 'Una sesión sin terminar apareció en el historial'; end if;
  -- Son las MÁS RECIENTES: la sesión 12 está, la 4 (la novena desde el final) no.
  if not exists (select 1 from public.exercise_recent_sessions(array['Leg_Press'], 8) where workout_id = '00000000-0000-4000-a000-000000090012') then
    raise exception 'Falta la sesión más reciente';
  end if;
  if exists (select 1 from public.exercise_recent_sessions(array['Leg_Press'], 8) where workout_id = '00000000-0000-4000-a000-000000090004') then
    raise exception 'Apareció una sesión fuera de las 8 más recientes';
  end if;
  select count(*) into v_special from public.exercise_recent_sessions(array['Leg_Press'], 8)
   where set_kind = 'top' and shortfall_reason = 'fatiga';
  if v_special <> 1 then raise exception 'No llegaron el tipo y el motivo de serie corta (%).', v_special; end if;
  -- Orden: de la más antigua a la más reciente.
  if (select started_at from public.exercise_recent_sessions(array['Leg_Press'], 8) limit 1) <> v_oldest then
    raise exception 'El resultado no viene de la sesión más antigua a la más reciente';
  end if;
  -- n grande trae todas las terminadas; n inválido se acota.
  select count(distinct workout_id) into v_sessions from public.exercise_recent_sessions(array['Leg_Press'], 500);
  if v_sessions <> 12 then raise exception 'Con n=500 se esperaban 12 sesiones, hay %', v_sessions; end if;
  select count(distinct workout_id) into v_sessions from public.exercise_recent_sessions(array['Leg_Press'], 0);
  if v_sessions <> 1 then raise exception 'Con n=0 se esperaba 1 sesión (mínimo), hay %', v_sessions; end if;
  -- Lista demasiado larga.
  if pg_temp.intenta('select * from public.exercise_recent_sessions((select array_agg(g::text) from generate_series(1, 1001) g), 8)') not like '22023%' then
    raise exception 'Una lista de más de 1000 ejercicios debía rechazarse';
  end if;
end;
$$;
reset role;

-- Beto no ve nada de Ana ni al pedir el mismo ejercicio.
select pg_temp.login('00000000-0000-4000-a000-0000000000b9');
do $$
begin
  if exists (select 1 from public.exercise_recent_sessions(array['Leg_Press'], 50)) then
    raise exception 'INTRUSION: Beto vio series de Ana por exercise_recent_sessions';
  end if;
  if (select count(*) from public.exercise_recent_sessions(array['Hack_Squat'], 50)) <> 1 then
    raise exception 'Beto no ve su propia serie';
  end if;
end;
$$;
reset role;

-- ---------- 3. performed_exercise_ids ----------
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
do $$
begin
  if (select array_agg(x) from public.performed_exercise_ids() x) is distinct from array['Leg_Press'] then
    raise exception 'performed_exercise_ids de Ana: %', (select array_agg(x) from public.performed_exercise_ids() x);
  end if;
  -- Con una fecha posterior a todos sus entrenos no hay ninguno.
  if exists (select 1 from public.performed_exercise_ids(now() + interval '1 day')) then
    raise exception 'La fecha de corte no se respetó';
  end if;
end;
$$;
reset role;

-- ---------- 4. store_recommendations ----------
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
do $$
declare
  v_week date := (date_trunc('week', now()))::date - 7;
  v_n int;
  v_status text;
  v_rows jsonb;
begin
  v_rows := jsonb_build_array(
    jsonb_build_object('exercise_id', 'Leg_Press', 'week_start', v_week, 'action', 'subir', 'current_value', 100, 'suggested_value', 105,
      'load_unit', 'kg', 'reason', 'Cumpliste el rango', 'evidence', jsonb_build_object('weekly_policy', 1),
      'user_id', '00000000-0000-4000-a000-0000000000b9'),
    jsonb_build_object('exercise_id', 'Hack_Squat', 'week_start', v_week, 'action', 'mantener', 'current_value', null, 'suggested_value', null,
      'load_unit', 'kg', 'reason', repeat('x', 700), 'evidence', jsonb_build_object('weekly_policy', 1)),
    -- Duplicado dentro del mismo lote: no debe romper el lote.
    jsonb_build_object('exercise_id', 'Leg_Press', 'week_start', v_week, 'action', 'subir', 'current_value', 100, 'suggested_value', 105,
      'load_unit', 'kg', 'reason', 'Duplicado', 'evidence', jsonb_build_object('weekly_policy', 1)));
  v_n := public.store_recommendations(v_rows);
  if v_n <> 2 then raise exception 'Se esperaban 2 filas guardadas, hay %', v_n; end if;
  if (select count(*) from public.load_recommendations where user_id = '00000000-0000-4000-a000-0000000000a9') <> 2 then
    raise exception 'No se guardaron las 2 recomendaciones de Ana';
  end if;
  if exists (select 1 from public.load_recommendations where user_id = '00000000-0000-4000-a000-0000000000b9') then
    raise exception 'El user_id enviado por el cliente no se ignoró';
  end if;
  if (select char_length(reason) from public.load_recommendations where exercise_id = 'Hack_Squat') <> 600 then
    raise exception 'El motivo no se recortó a 600 caracteres';
  end if;
  -- Reintento idempotente: una pendiente se actualiza, no se duplica.
  v_n := public.store_recommendations(jsonb_build_array(
    jsonb_build_object('exercise_id', 'Leg_Press', 'week_start', v_week, 'action', 'bajar', 'current_value', 100, 'suggested_value', 95,
      'load_unit', 'kg', 'reason', 'Reintento', 'evidence', jsonb_build_object('weekly_policy', 1))));
  if (select action from public.load_recommendations where exercise_id = 'Leg_Press') <> 'bajar' then
    raise exception 'Una recomendación pendiente debía actualizarse';
  end if;
  -- Una ya aceptada no se reescribe.
  update public.load_recommendations set status = 'aceptada', decided_at = now() where exercise_id = 'Leg_Press';
  v_n := public.store_recommendations(jsonb_build_array(
    jsonb_build_object('exercise_id', 'Leg_Press', 'week_start', v_week, 'action', 'subir', 'current_value', 1, 'suggested_value', 2,
      'load_unit', 'kg', 'reason', 'No debe pisarla', 'evidence', jsonb_build_object('weekly_policy', 1))));
  select status into v_status from public.load_recommendations where exercise_id = 'Leg_Press';
  if v_n <> 0 or v_status <> 'aceptada' or (select reason from public.load_recommendations where exercise_id = 'Leg_Press') = 'No debe pisarla' then
    raise exception 'Una recomendación ya decidida se reescribió (n=%, estado=%)', v_n, v_status;
  end if;
  -- Entrada inválida.
  if pg_temp.intenta('select public.store_recommendations(''{"a": 1}'')') not like '22023%' then
    raise exception 'Un objeto no debía aceptarse como lista';
  end if;
  if pg_temp.intenta($q$select public.store_recommendations('[{"exercise_id":"Leg_Press","week_start":"2026-01-05","action":"inventada","reason":"x"}]')$q$) not like '23514%' then
    raise exception 'Una acción inválida debía rechazarse por el CHECK de la tabla';
  end if;
end;
$$;
reset role;

-- Beto: sus recomendaciones no tocan las de Ana (RLS).
select pg_temp.login('00000000-0000-4000-a000-0000000000b9');
do $$
declare v_week date := (date_trunc('week', now()))::date - 7;
begin
  perform public.store_recommendations(jsonb_build_array(
    jsonb_build_object('exercise_id', 'Hack_Squat', 'week_start', v_week, 'action', 'subir', 'current_value', 50, 'suggested_value', 55,
      'load_unit', 'kg', 'reason', 'De Beto', 'evidence', '{}'::jsonb)));
  if (select count(*) from public.load_recommendations) <> 1 then
    raise exception 'INTRUSION: Beto ve % recomendaciones (debía ver solo la suya)', (select count(*) from public.load_recommendations);
  end if;
end;
$$;
reset role;

-- ---------- 5. export_my_data sin claves nulas ----------
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
do $$
declare v jsonb; v_text text;
begin
  v := public.export_my_data();
  v_text := v::text;
  if v ->> 'format' <> 'dinovance-gym' then raise exception 'La exportación perdió su formato'; end if;
  if jsonb_array_length(v -> 'workouts') <> 13 then raise exception 'Se esperaban 13 entrenamientos exportados'; end if;
  if v_text ~ '": null' then raise exception 'La exportación aún trae claves con valor null'; end if;
  if (v -> 'workouts' -> 0 -> 'sets' -> 0 ->> 'exercise_id') is null or (v -> 'workouts' -> 0 ->> 'client_id') is null then
    raise exception 'Faltan campos obligatorios en el entrenamiento exportado';
  end if;
  -- Lo exportado se puede reimportar (otra persona): sin claves null, la importación sigue aceptándolo.
  if (v -> 'weekly_reports') is null or (v -> 'load_recommendations') is null then
    raise exception 'Faltan secciones en la exportación';
  end if;
end;
$$;
reset role;

-- ---------- 6. catalog_fingerprint ----------
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
create temp table fp_antes as select public.catalog_fingerprint() as fp;
grant select on fp_antes to authenticated;
do $$
begin
  if (select fp from fp_antes) <> public.catalog_fingerprint() then raise exception 'La huella no es estable'; end if;
  if char_length((select fp from fp_antes)) <> 32 then raise exception 'La huella debía ser un md5'; end if;
end;
$$;
reset role;
update public.exercises set name = name || ' (editado)' where id = 'Leg_Press';
select pg_temp.login('00000000-0000-4000-a000-0000000000a9');
do $$
begin
  if (select fp from fp_antes) = public.catalog_fingerprint() then raise exception 'La huella no cambió al editar el catálogo'; end if;
end;
$$;
reset role;

-- ---------- 7. Índices ----------
do $$
declare v text;
begin
  foreach v in array array['set_logs_workout_exercise_idx', 'routine_exercises_exercise_idx',
                           'exercise_preferences_exercise_idx', 'exercise_ratings_exercise_idx'] loop
    if not exists (select 1 from pg_catalog.pg_index where indexrelid = to_regclass('public.' || v) and indisvalid) then
      raise exception 'Falta el índice válido %', v;
    end if;
  end loop;
end;
$$;

select 'OK: pruebas de RPC de rendimiento (029) superadas' as resultado;
rollback;
