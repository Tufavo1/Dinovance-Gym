-- Pruebas ADVERSARIALES de aislamiento entre personas y del rol anónimo, con DATOS SINTÉTICOS.
-- Regresión: deben pasar hoy y después de cada cambio de esquema. Completan integration.sql, que
-- ya cubre la lectura cruzada de varias tablas; aquí se recorren TODAS las tablas personales con
-- SELECT, INSERT, UPDATE y DELETE cruzados, y el rol `anon`.
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
--
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
-- Si algo falla, psql termina con error.
\set VERBOSITY terse
begin;

-- ---------- Tres personas sintéticas ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.aislamiento@example.test', '{"full_name": "Ana Aislamiento"}'),
  ('00000000-0000-4000-a000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.aislamiento@example.test', '{"full_name": "Beto Aislamiento"}'),
  ('00000000-0000-4000-a000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'caro.aislamiento@example.test', '{"full_name": "Caro Aislamiento"}');
insert into public.profiles (id, full_name) values
  ('00000000-0000-4000-a000-0000000000a1', 'Ana Aislamiento'),
  ('00000000-0000-4000-a000-0000000000b1', 'Beto Aislamiento'),
  ('00000000-0000-4000-a000-0000000000c1', 'Caro Aislamiento')
on conflict (id) do update set full_name = excluded.full_name;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a1') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b1') $$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;

-- Tablas personales: cómo se reconoce una fila de Ana (para comprobar después que sigue intacta).
-- Desde la 019 las funciones nuevas de postgres ya no son ejecutables por PUBLIC (tampoco las de
-- pg_temp): los roles de la API necesitan permiso explícito para cambiar de persona en la prueba.
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table personal_tables (tbl text primary key, ana_filter text not null);
insert into personal_tables values
  ('profiles',               $$id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('health_profiles',        $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('injury_records',         $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('body_metrics',           $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('body_measurements',      $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('routines',               $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('routine_days',           $$routine_id = '00000000-0000-4000-a000-00000000aaa1'$$),
  ('routine_exercises',      $$day_id = '00000000-0000-4000-a000-00000000aad1'$$),
  ('workout_logs',           $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('set_logs',               $$workout_id = '00000000-0000-4000-a000-00000000aa01'$$),
  ('exercise_ratings',       $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('exercise_preferences',   $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('exercise_load_settings', $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('fitness_goals',          $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('load_recommendations',   $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('weekly_reports',         $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('partner_links',          $$requester_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('audit_log',              $$owner_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('own_gear',               $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('exercise_one_rm',        $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('exercise_clearances',    $$user_id = '00000000-0000-4000-a000-0000000000a1'$$),
  ('consent_records',        $$user_id = '00000000-0000-4000-a000-0000000000a1'$$);
create temp table fingerprints (tbl text primary key, n bigint not null, digest text);
grant select on personal_tables to authenticated, anon;

-- Huella de las filas de Ana en cada tabla (se calcula como superusuario).
create function pg_temp.fingerprint(p_tbl text, p_filter text, out n bigint, out digest text) language plpgsql as $$
begin
  execute format(
    'select count(*), md5(coalesce(string_agg(t::text, ''|'' order by t::text), '''')) from public.%I t where %s',
    p_tbl, p_filter) into n, digest;
end;
$$;

-- ---------- 1. Ana crea una fila en cada tabla personal ----------
select pg_temp.ana();
insert into public.health_profiles (user_id, has_medical_condition, medical_notes, consent_health_data)
  values ('00000000-0000-4000-a000-0000000000a1', true, 'NOTA-SINTETICA-DE-ANA', true);
insert into public.body_metrics (weight_kg) values (77.7);
insert into public.own_gear (name) values ('Implemento propio de Ana');
insert into public.exercise_one_rm (exercise_id, kg) values ('Leg_Press', 100);
select public.grant_exercise_clearance('Leg_Press', 'Visto bueno de mi kinesiólogo');
insert into public.body_measurements (kind, value) values ('cintura', 88.8);
insert into public.routines (id, name, is_active) values ('00000000-0000-4000-a000-00000000aaa1', 'Rutina de Ana', true);
insert into public.routine_days (id, routine_id, day_index, name)
  values ('00000000-0000-4000-a000-00000000aad1', '00000000-0000-4000-a000-00000000aaa1', 1, 'Día de Ana');
insert into public.routine_exercises (day_id, exercise_id, position) values ('00000000-0000-4000-a000-00000000aad1', 'Leg_Press', 1);
insert into public.workout_logs (id, routine_day_id, started_at, finished_at)
  values ('00000000-0000-4000-a000-00000000aa01', '00000000-0000-4000-a000-00000000aad1', now() - interval '1 hour', now());
insert into public.set_logs (workout_id, exercise_id, set_number, reps, weight_kg)
  values ('00000000-0000-4000-a000-00000000aa01', 'Leg_Press', 1, 8, 123.4);
insert into public.exercise_ratings (workout_id, exercise_id, rating) values ('00000000-0000-4000-a000-00000000aa01', 'Leg_Press', 9);
insert into public.exercise_preferences (exercise_id, reason) values ('Hack_Squat', 'molestia');
insert into public.exercise_load_settings (exercise_id, load_unit, load_kind) values ('Leg_Press', 'kg', 'total');
insert into public.fitness_goals (kind, title, start_value, target_value, unit) values ('entrenos_semana', 'Meta de Ana', 2, 4, 'veces');
insert into public.load_recommendations (exercise_id, week_start, action, load_unit, reason)
  values ('Leg_Press', date_trunc('week', now())::date, 'mantener', 'kg', 'Recomendación de Ana');
-- La lesión va DESPUÉS de crear la rutina: desde la 021 un trigger rechaza ejercicios contraindicados al insertarlos.
insert into public.injury_records (body_area, kind, description) values ('rodilla', 'lesion', 'LESION-SINTETICA-DE-ANA');
insert into public.weekly_reports (week_start, report) values (date_trunc('week', now())::date, '{"nota": "informe de Ana"}');
-- Deja rastro en el historial de modificaciones.
update public.body_metrics set weight_kg = 78.1;

reset role;
-- Vínculo de pareja de Ana con una TERCERA persona: Beto no participa.
insert into public.partner_links (requester_id, partner_id, status)
  values ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-0000000000c1', 'aceptada');

do $$
declare t record; f record;
begin
  for t in select * from personal_tables loop
    f := pg_temp.fingerprint(t.tbl, t.ana_filter);
    assert f.n >= 1, format('la prueba no sembró ninguna fila de Ana en %s', t.tbl);
    insert into fingerprints values (t.tbl, f.n, f.digest);
  end loop;
  -- La lista de tablas personales de esta prueba está al día con el esquema.
  assert not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.policyname in ('propio', 'propio_lectura', 'vinculo_lectura')
      and p.tablename not in (select tbl from personal_tables)
  ), 'hay una tabla personal nueva que esta prueba no recorre: añádela a personal_tables';
  assert not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  ), 'hay una tabla de public sin RLS activado';
end;
$$;

-- ---------- 2. Rol anónimo: ninguna fila, ninguna escritura, ninguna función ----------
do $$
declare
  t record;
  n bigint;
  v_fn text;
begin
  -- Ninguna función de negocio es ejecutable sin sesión (las de disparador no se pueden invocar).
  select string_agg(p.proname, ', ') into v_fn
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
    and has_function_privilege('anon', p.oid, 'execute')
    -- Migración 032: las únicas funciones abiertas al invitado son estas cinco, de solo lectura (guest_access.sql).
    and p.proname <> all (array['guest_area_muscles', 'guest_catalog_contraindications', 'guest_catalog_exercises', 'guest_get_publication', 'guest_list_publications']);
  assert v_fn is null, format('funciones ejecutables por anon: %s', v_fn);

  perform pg_temp.anonimo();
  for t in select tbl from personal_tables
           union all select unnest(array['set_history', 'exercise_times', 'end_reason_stats']) loop
    -- Lectura: 0 filas, o permiso denegado si además se revocó el privilegio de tabla.
    begin
      execute format('select count(*) from public.%I', t.tbl) into n;
      assert n = 0, format('anon lee %s filas de %s', n, t.tbl);
    exception when insufficient_privilege then null;
    end;
  end loop;

  for t in select tbl from personal_tables loop
    -- Primera columna normal (ni identidad ni generada): el UPDATE llega hasta RLS.
    select attname into v_fn from pg_attribute
    where attrelid = format('public.%I', t.tbl)::regclass and attnum > 0 and not attisdropped
      and attidentity = '' and attgenerated = '' and attname not in ('id', 'user_id', 'owner_id')
    order by attnum limit 1;
    begin
      execute format('update public.%I set %I = %I', t.tbl, v_fn, v_fn);
      get diagnostics n = row_count;
      assert n = 0, format('anon modificó %s filas de %s', n, t.tbl);
    exception when insufficient_privilege then null;
    end;
    begin
      execute format('delete from public.%I', t.tbl);
      get diagnostics n = row_count;
      assert n = 0, format('anon borró %s filas de %s', n, t.tbl);
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Escrituras a nombre de Ana.
  begin
    insert into public.body_metrics (user_id, weight_kg) values ('00000000-0000-4000-a000-0000000000a1', 50);
    assert false, 'anon insertó una medición a nombre de Ana';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.injury_records (user_id, body_area, kind) values ('00000000-0000-4000-a000-0000000000a1', 'rodilla', 'lesion');
    assert false, 'anon insertó una lesión a nombre de Ana';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.health_profiles (user_id) values ('00000000-0000-4000-a000-0000000000a1');
    assert false, 'anon insertó un perfil de salud';
  exception when insufficient_privilege or unique_violation then null;
  end;
  begin
    insert into public.audit_log (owner_id, table_name, row_id, action, old_data)
      values ('00000000-0000-4000-a000-0000000000a1', 'x', 'x', 'DELETE', '{}');
    assert false, 'anon escribió en el historial';
  exception when insufficient_privilege then null;
  end;

  -- Funciones: sin sesión, todas rechazan.
  begin perform public.export_my_data(); assert false, 'anon exportó datos';
  exception when insufficient_privilege then null; end;
  begin perform * from public.my_partner(); assert false, 'anon consultó el vínculo';
  exception when insufficient_privilege then null; end;
  begin perform public.invite_partner('ana.aislamiento@example.test'); assert false, 'anon invitó';
  exception when insufficient_privilege then null; end;
  begin perform public.partner_weekly_summary(4); assert false, 'anon leyó el resumen de pareja';
  exception when insufficient_privilege then null; end;
  begin
    perform public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(), 'sets', '[]'::jsonb));
    assert false, 'anon registró un entrenamiento';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- ---------- 3. Beto contra los datos de Ana: lectura, UPDATE y DELETE cruzados en todas las tablas ----------
select pg_temp.beto();
do $$
declare
  t record;
  n bigint;
  v_col text;
begin
  for t in select * from personal_tables loop
    execute format('select count(*) from public.%I where %s', t.tbl, t.ana_filter) into n;
    assert n = 0, format('Beto lee %s filas de Ana en %s', n, t.tbl);

    select attname into v_col from pg_attribute
    where attrelid = format('public.%I', t.tbl)::regclass and attnum > 0 and not attisdropped
      and attname not in ('id', 'user_id', 'owner_id') and attidentity = '' and attgenerated = '' order by attnum limit 1;
    begin
      execute format('update public.%I set %I = %I where %s', t.tbl, v_col, v_col, t.ana_filter);
      get diagnostics n = row_count;
      assert n = 0, format('Beto modificó %s filas de Ana en %s', n, t.tbl);
    exception when insufficient_privilege then null;
    end;
    begin
      execute format('delete from public.%I where %s', t.tbl, t.ana_filter);
      get diagnostics n = row_count;
      assert n = 0, format('Beto borró %s filas de Ana en %s', n, t.tbl);
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Sin filtro: lo único que Beto alcanza es su propio perfil.
  for t in select * from personal_tables where tbl <> 'profiles' loop
    execute format('select count(*) from public.%I', t.tbl) into n;
    assert n = 0, format('Beto ve %s filas en %s', n, t.tbl);
  end loop;
  assert (select count(*) from public.profiles) = 1, 'Beto ve perfiles ajenos';
  assert (select count(*) from public.set_history) = 0 and (select count(*) from public.exercise_times) = 0
     and (select count(*) from public.end_reason_stats) = 0, 'las vistas exponen datos de Ana';
  assert jsonb_array_length(public.export_my_data() -> 'injuries') = 0
     and coalesce(public.export_my_data() -> 'health_profile', 'null'::jsonb) = 'null'::jsonb -- 029: sin claves nulas
     and public.export_my_data()::text !~ 'DE-ANA|de Ana', 'la exportación de Beto trae datos de Ana';
end;
$$;

-- ---------- 3b. Sin canal lateral: Beto no aprende nada de las restricciones de Ana ----------
-- El trigger de la 021 valida contra la dueña de la rutina. Cuando quien escribe NO es la dueña, el rechazo
-- debe ser el de permisos (42501) y su mensaje no puede revelar lesiones, zonas ni códigos de restricción.
reset role;
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles) values
  ('synthetic-iso-squat', 'Synthetic Iso Squat', 'strength', 'beginner', 'compound', 'machine', '{quadriceps}', '{glutes}'),
  ('synthetic-iso-press', 'Synthetic Iso Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{triceps}')
on conflict (id) do nothing;
select pg_temp.beto();
do $$
declare
  v_day constant uuid := '00000000-0000-4000-a000-00000000aad1';
  v_ex text; v_state text; v_msg text; n int; v_pos int := 40;
begin
  -- INSERT en un día de Ana: ejercicio contraindicado para ella (cuádriceps con rodilla) Y uno seguro.
  foreach v_ex in array array['synthetic-iso-squat', 'synthetic-iso-press', 'Hack_Squat'] loop
    v_pos := v_pos + 1;
    begin
      insert into public.routine_exercises (day_id, exercise_id, position) values (v_day, v_ex, v_pos);
      raise exception 'INTRUSION: Beto insertó % en el día de Ana', v_ex;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      assert v_state <> 'P0001' or v_msg not like 'INTRUSION%', v_msg;
      assert v_state = '42501', format('INSERT de Beto (%s) en el día de Ana debía dar 42501; dio %s: %s', v_ex, v_state, v_msg);
      assert v_msg !~* 'CONTRA_|lesi|rodilla|hombro|embarazo|condici|zona|restric',
        format('el rechazo de INSERT (%s) revela restricciones de Ana: %s', v_ex, v_msg);
    end;
  end loop;

  -- UPDATE OF exercise_id sobre una fila de Ana: o 42501 o 0 filas (RLS la oculta), nunca un mensaje revelador.
  foreach v_ex in array array['synthetic-iso-squat', 'synthetic-iso-press'] loop
    begin
      update public.routine_exercises set exercise_id = v_ex where day_id = v_day;
      get diagnostics n = row_count;
      assert n = 0, format('Beto modificó %s ejercicios de Ana (UPDATE a %s)', n, v_ex);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      assert v_state = '42501', format('UPDATE de Beto (%s) sobre una fila de Ana debía dar 42501 o 0 filas; dio %s: %s', v_ex, v_state, v_msg);
      assert v_msg !~* 'CONTRA_|lesi|rodilla|hombro|embarazo|condici|zona|restric',
        format('el rechazo de UPDATE (%s) revela restricciones de Ana: %s', v_ex, v_msg);
    end;
  end loop;
end;
$$;

-- ---------- 4. Beto intenta escribir a nombre de Ana o dentro de sus registros ----------
do $$
declare
  v_attempt record;
  v_own uuid;
begin
  for v_attempt in
    select * from (values
      ('perfil de salud a nombre de Ana',
       $q$insert into public.health_profiles (user_id) values ('00000000-0000-4000-a000-0000000000a1')$q$),
      ('lesión a nombre de Ana',
       $q$insert into public.injury_records (user_id, body_area, kind) values ('00000000-0000-4000-a000-0000000000a1', 'hombro', 'lesion')$q$),
      ('peso a nombre de Ana',
       $q$insert into public.body_metrics (user_id, measured_on, weight_kg) values ('00000000-0000-4000-a000-0000000000a1', current_date - 3, 50)$q$),
      ('medición a nombre de Ana',
       $q$insert into public.body_measurements (user_id, kind, value) values ('00000000-0000-4000-a000-0000000000a1', 'cadera', 90)$q$),
      ('rutina a nombre de Ana',
       $q$insert into public.routines (user_id, name) values ('00000000-0000-4000-a000-0000000000a1', 'intrusa')$q$),
      ('día dentro de la rutina de Ana',
       $q$insert into public.routine_days (routine_id, day_index, name) values ('00000000-0000-4000-a000-00000000aaa1', 2, 'intruso')$q$),
      ('ejercicio dentro del día de Ana',
       $q$insert into public.routine_exercises (day_id, exercise_id, position) values ('00000000-0000-4000-a000-00000000aad1', 'Hack_Squat', 2)$q$),
      ('entrenamiento a nombre de Ana',
       $q$insert into public.workout_logs (user_id, started_at, finished_at) values ('00000000-0000-4000-a000-0000000000a1', now() - interval '1 hour', now())$q$),
      ('serie dentro del entrenamiento de Ana',
       $q$insert into public.set_logs (workout_id, exercise_id, set_number, reps) values ('00000000-0000-4000-a000-00000000aa01', 'Leg_Press', 9, 1)$q$),
      ('calificación dentro del entrenamiento de Ana',
       $q$insert into public.exercise_ratings (workout_id, exercise_id, rating) values ('00000000-0000-4000-a000-00000000aa01', 'Hack_Squat', 1)$q$),
      ('preferencia a nombre de Ana',
       $q$insert into public.exercise_preferences (user_id, exercise_id, reason) values ('00000000-0000-4000-a000-0000000000a1', 'Leg_Extensions', 'molestia')$q$),
      ('configuración de carga a nombre de Ana',
       $q$insert into public.exercise_load_settings (user_id, exercise_id, load_unit, load_kind) values ('00000000-0000-4000-a000-0000000000a1', 'Hack_Squat', 'kg', 'total')$q$),
      ('meta a nombre de Ana',
       $q$insert into public.fitness_goals (user_id, kind, title, start_value, target_value, unit) values ('00000000-0000-4000-a000-0000000000a1', 'entrenos_semana', 'intrusa', 1, 2, 'veces')$q$),
      ('recomendación a nombre de Ana',
       $q$insert into public.load_recommendations (user_id, exercise_id, week_start, action, load_unit, reason) values ('00000000-0000-4000-a000-0000000000a1', 'Hack_Squat', date_trunc('week', now())::date, 'subir', 'kg', 'intrusa')$q$),
      ('informe semanal a nombre de Ana',
       $q$insert into public.weekly_reports (user_id, week_start, report) values ('00000000-0000-4000-a000-0000000000a1', (date_trunc('week', now()) - interval '7 days')::date, '{}')$q$),
      ('entrada en el historial de Ana',
       $q$insert into public.audit_log (owner_id, table_name, row_id, action, old_data) values ('00000000-0000-4000-a000-0000000000a1', 'x', 'x', 'DELETE', '{}')$q$),
      ('vínculo de pareja ya aceptado con Ana',
       $q$insert into public.partner_links (requester_id, partner_id, status, partner_shares_stats) values ('00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-0000000000a1', 'aceptada', true)$q$),
      ('entrenamiento propio sobre un día de la rutina de Ana (log_workout)',
       $q$select public.log_workout(jsonb_build_object('routine_day_id', '00000000-0000-4000-a000-00000000aad1', 'started_at', now() - interval '1 hour', 'finished_at', now(), 'sets', '[]'::jsonb))$q$),
      ('activar la rutina de Ana',
       $q$select public.activate_routine('00000000-0000-4000-a000-00000000aaa1')$q$),
      ('reemplazar los ejercicios del día de Ana',
       $q$select public.replace_day_exercises('00000000-0000-4000-a000-00000000aad1', '[]'::jsonb, 30)$q$),
      ('compartir la rutina de Ana',
       $q$select public.share_routine_with_partner('00000000-0000-4000-a000-00000000aaa1')$q$)
    ) as x(what, stmt)
  loop
    begin
      execute v_attempt.stmt;
      raise exception 'INTRUSION: Beto pudo: %', v_attempt.what;
    exception
      when insufficient_privilege or foreign_key_violation or no_data_found or check_violation then null;
    end;
  end loop;

  -- Reasignar a Ana una fila propia (asignación masiva de user_id).
  insert into public.body_metrics (weight_kg) values (60) returning id into v_own;
  begin
    update public.body_metrics set user_id = '00000000-0000-4000-a000-0000000000a1' where id = v_own;
    assert false, 'Beto reasignó una medición suya a Ana';
  exception when insufficient_privilege or unique_violation then null;
  end;
  delete from public.body_metrics where id = v_own;
  begin
    update public.profiles set id = '00000000-0000-4000-a000-0000000000a1' where id = '00000000-0000-4000-a000-0000000000b1';
    assert false, 'Beto cambió el id de su perfil por el de Ana';
  exception when insufficient_privilege or unique_violation or foreign_key_violation then null;
  end;

  -- Tampoco puede aceptar ni forzar el vínculo de otras personas.
  -- Desde la 034 authenticated no tiene UPDATE sobre partner_links: se rechaza con 42501 (antes: 0 filas por RLS).
  begin
    update public.partner_links set status = 'aceptada', partner_shares_stats = true, requester_shares_stats = true;
    assert not found, 'Beto modificó un vínculo ajeno';
  exception when insufficient_privilege then null;
  end;
  assert (public.partner_weekly_summary(8) ->> 'available')::boolean = false, 'Beto obtuvo un resumen sin vínculo';
end;
$$;

-- ---------- 5. Ana tampoco puede reescribir su propio historial de modificaciones ----------
select pg_temp.ana();
do $$
begin
  assert (select count(*) from public.audit_log) >= 1, 'Ana no ve su propio historial';
  begin
    update public.audit_log set old_data = '{}';
    assert not found, 'Ana reescribió su historial';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.audit_log;
    assert not found, 'Ana borró su historial';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- ---------- 6. Tras todos los ataques, los datos de Ana siguen exactamente igual ----------
reset role;
do $$
declare t record; f record;
begin
  for t in select p.tbl, p.ana_filter, fp.n, fp.digest from personal_tables p join fingerprints fp using (tbl) loop
    f := pg_temp.fingerprint(t.tbl, t.ana_filter);
    assert f.n = t.n and f.digest = t.digest, format('las filas de Ana en %s cambiaron (antes %s, ahora %s)', t.tbl, t.n, f.n);
  end loop;
  assert not exists (select 1 from public.workout_logs where routine_day_id = '00000000-0000-4000-a000-00000000aad1'
                     and user_id <> '00000000-0000-4000-a000-0000000000a1'), 'quedó un entrenamiento ajeno sobre la rutina de Ana';
end;
$$;

select 'OK: pruebas de aislamiento superadas' as resultado;
rollback;
