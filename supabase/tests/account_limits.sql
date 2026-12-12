-- Pruebas de la migración 025 (límites, ventana de fechas, tope de importación, borrado de cuenta), con
-- DATOS SINTÉTICOS. Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'cuenta.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Cuenta ' || x.n)
from (values ('a9', 'ana'), ('b9', 'beto'), ('c9', 'caro')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Cuenta ' || x.n
from (values ('a9', 'ana'), ('b9', 'beto'), ('c9', 'caro')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;
insert into public.partner_links (requester_id, partner_id, status, accepted_at)
values ('00000000-0000-4000-a000-0000000000b9', '00000000-0000-4000-a000-0000000000a9', 'aceptada', now());
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles)
values ('synthetic-acct-catalog', 'Synthetic Account Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}')
on conflict (id) do nothing;

create function pg_temp.u(p_k text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000' || p_k, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000' || p_k, true);
end;
$$;
create function pg_temp.uid(p_k text) returns text language sql as $$
  select '00000000-0000-4000-a000-0000000000' || p_k $$;
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
-- Entrenamiento mínimo; p_over sobrescribe campos, p_set sobrescribe campos de la serie.
create function pg_temp.entreno(p_started timestamptz, p_set jsonb default '{}', p_over jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object(
    'started_at', p_started, 'finished_at', p_started + interval '1 hour', 'session_rpe', 7,
    'sets', jsonb_build_array(jsonb_build_object('exercise_id', 'synthetic-acct-catalog', 'set_number', 1,
                                                  'reps', 10, 'weight_kg', 50, 'rir', 2) || p_set)) || p_over $$;
create function pg_temp.rutina(p_name text, p_exercises text[]) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', p_name, 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio', 'notes', null,
    'days', jsonb_build_array(jsonb_build_object(
      'day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30, 'objective', null,
      'exercises', (select jsonb_agg(jsonb_build_object(
          'exercise_id', e, 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))
        from unnest(p_exercises) as e))));
$$;
create function pg_temp.ej(p_k text, p_name text, p_vis text) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', p_name, 'category', 'strength', 'equipment', 'dumbbell', 'primary_muscle', 'lats',
    'secondary_muscles', jsonb_build_array('biceps'), 'movement_pattern', 'traccion_horizontal',
    'instructions', jsonb_build_array('Apoya la rodilla.', 'Tira del codo hacia la cadera.'),
    'images', jsonb_build_array(pg_temp.uid(p_k) || '/abcdefgh1.webp'), 'visibility', p_vis) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ctx (k text primary key, val text);
grant all on ctx to authenticated, anon;
reset role;

-- =====================================================================================
-- 1. Restricciones de longitud y rango
-- =====================================================================================
do $$
declare v text;
begin
  perform pg_temp.u('a9');
  v := pg_temp.intenta($q$update public.profiles set full_name = repeat('x', 121) where id = auth.uid()$q$);
  assert v like '23514%', format('1a: nombre de 121 caracteres debía dar 23514; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set phone = repeat('9', 31) where id = auth.uid()$q$);
  assert v like '23514%', format('1b: teléfono de 31 caracteres debía dar 23514; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set full_name = repeat('x', 120), phone = repeat('9', 30) where id = auth.uid()$q$);
  assert v = 'sin error', format('1c: 120 y 30 caracteres son válidos; dio %s', v);

  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours', '{"reps": 201}'))$q$);
  assert v like '23514%', format('1d: reps 201 debía dar 23514; dio %s', v);
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours', '{"weight_kg": 1001}'))$q$);
  assert v like '23514%', format('1e: 1001 kg debía dar 23514; dio %s', v);
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours', '{"load_value": 2300, "load_unit": "lb"}'))$q$);
  assert v like '23514%', format('1f: 2300 lb (1043 kg) debía dar 23514; dio %s', v);
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours', '{"reps": 200, "weight_kg": 1000}'))$q$);
  assert v = 'sin error', format('1g: 200 reps y 1000 kg son válidos; dio %s', v);
  reset role;

  -- Las restricciones existen y están validadas (aquí la base es nueva).
  assert (select count(*) from pg_constraint
          where conname in ('profiles_full_name_len_check', 'profiles_phone_len_check', 'set_logs_ranges_check') and convalidated) = 3,
    '1h: faltan restricciones validadas';
end;
$$;

-- Edad (14 a 100 años) en profiles.birth_date: la valida un disparador.
do $$
declare v text;
begin
  perform pg_temp.u('a9');
  v := pg_temp.intenta($q$update public.profiles set birth_date = (current_date - interval '13 years 11 months')::date where id = auth.uid()$q$);
  assert v like '22023%entre 14 y 100%', format('1i: 13 años debía dar 22023; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set birth_date = (current_date - interval '101 years 1 day')::date where id = auth.uid()$q$);
  assert v like '22023%', format('1j: 101 años debía dar 22023; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set birth_date = current_date + 1 where id = auth.uid()$q$);
  assert v like '22023%', format('1k: fecha futura debía dar 22023; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set birth_date = (current_date - interval '14 years')::date where id = auth.uid()$q$);
  assert v = 'sin error', format('1l: 14 años exactos es válido; dio %s', v);
  v := pg_temp.intenta($q$update public.profiles set birth_date = (current_date - interval '100 years')::date where id = auth.uid()$q$);
  assert v = 'sin error', format('1m: 100 años es válido; dio %s', v);
  reset role;
  -- Una fila antigua fuera de rango no impide otras actualizaciones del perfil.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  alter table public.profiles disable trigger profiles_birth_date_check;
  update public.profiles set birth_date = date '2020-01-01' where id = pg_temp.uid('c9')::uuid;
  alter table public.profiles enable trigger profiles_birth_date_check;
  perform pg_temp.u('c9');
  v := pg_temp.intenta($q$update public.profiles set full_name = 'Caro nueva' where id = auth.uid()$q$);
  assert v = 'sin error', format('1n: actualizar otro campo con una fecha antigua no debía fallar; dio %s', v);
  reset role;
end;
$$;

-- Registro: la metadata larga se trunca (no bloquea el alta).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-4000-a000-0000000000d9', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'cuenta.larga@example.test',
        jsonb_build_object('full_name', repeat('n', 500), 'phone', repeat('1', 99), 'country', repeat('c', 200)));
do $$
begin
  assert (select char_length(full_name) from public.profiles where id = '00000000-0000-4000-a000-0000000000d9') = 120,
    '2a: el nombre del registro debía truncarse a 120';
  assert (select char_length(phone) from public.profiles where id = '00000000-0000-4000-a000-0000000000d9') = 30,
    '2b: el teléfono del registro debía truncarse a 30';
  assert (select char_length(country) from public.profiles where id = '00000000-0000-4000-a000-0000000000d9') = 60,
    '2c: el país del registro debía truncarse a 60';
end;
$$;

-- =====================================================================================
-- 3. log_workout: ventana de 180 días y finished_at del servidor
-- =====================================================================================
do $$
declare v text; v_id uuid; v_fin timestamptz; v_n int;
begin
  perform pg_temp.u('a9');
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '181 days'))$q$);
  assert v like '22023%180 días%', format('3a: 181 días debía dar 22023; dio %s', v);
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '179 days'))$q$);
  assert v = 'sin error', format('3b: 179 días es válido; dio %s', v);
  -- Un cliente no puede saltarse la ventana diciendo que es una importación.
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '181 days', '{}', '{"source": "importado"}'))$q$);
  assert v like '22023%', format('3c: source=importado no exime la ventana; dio %s', v);
  -- Sin finished_at: el servidor usa now().
  v_id := public.log_workout((pg_temp.entreno(now() - interval '1 hour')) - 'finished_at');
  select finished_at into v_fin from public.workout_logs where id = v_id;
  assert abs(extract(epoch from (now() - v_fin))) < 5, format('3d: finished_at debía ser now(); es %s', v_fin);
  -- La importación conserva su propio camino (fechas antiguas permitidas) y la bandera se apaga al terminar.
  v_n := (public.import_my_workouts(jsonb_build_array(pg_temp.entreno(now() - interval '400 days'))) ->> 'imported')::int;
  assert v_n = 1, '3e: la importación de un entrenamiento de hace 400 días debía funcionar';
  assert coalesce(current_setting('dinovance.importing', true), '') = 'off', '3f: la bandera de importación debía apagarse';
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '400 days'))$q$);
  assert v like '22023%', format('3g: tras importar, log_workout vuelve a aplicar la ventana; dio %s', v);
  reset role;
end;
$$;

-- =====================================================================================
-- 4. import_my_workouts: tope de tamaño
-- =====================================================================================
do $$
declare v text;
begin
  perform pg_temp.u('a9');
  v := pg_temp.intenta($q$select public.import_my_workouts(jsonb_build_array(
         pg_temp.entreno(now() - interval '2 days', '{}', jsonb_build_object('notes', repeat('x', 6000000)))))$q$);
  assert v like '22023%5 MB%', format('4a: más de 5 MB debía dar 22023; dio %s', left(v, 80));
  reset role;
end;
$$;

-- =====================================================================================
-- 5. delete_my_account
-- =====================================================================================
-- Datos: Ana tiene un ejercicio de pareja usado por Beto, uno personal sin uso ajeno y otro con nombre que
-- choca con uno de Beto. Beto tiene rutina y entrenamiento con el ejercicio de Ana. Caro es ajena a todo.
do $$
declare v_par text; v_priv text; v_clash text; v_rid uuid;
begin
  perform pg_temp.u('b9');
  insert into ctx values ('beto_clash', public.create_own_exercise(pg_temp.ej('b9', 'Remo chocante', 'personal')));
  reset role;

  perform pg_temp.u('a9');
  v_par := public.create_own_exercise(pg_temp.ej('a9', 'Remo compartido', 'pareja'));
  v_priv := public.create_own_exercise(pg_temp.ej('a9', 'Remo solo mío', 'personal'));
  v_clash := public.create_own_exercise(pg_temp.ej('a9', 'Remo chocante', 'pareja'));
  insert into ctx values ('par', v_par), ('priv', v_priv), ('clash', v_clash);
  perform public.save_routine(pg_temp.rutina('Ana rutina', array[v_priv, 'synthetic-acct-catalog']));
  perform public.log_workout(pg_temp.entreno(now() - interval '1 day'));
  reset role;
  insert into public.health_profiles (user_id) values (pg_temp.uid('a9')::uuid) on conflict do nothing;
  insert into public.exercise_preferences (user_id, exercise_id) values (pg_temp.uid('a9')::uuid, v_priv);

  perform pg_temp.u('b9');
  v_rid := public.save_routine(pg_temp.rutina('Beto rutina', array[v_par, v_clash, 'synthetic-acct-catalog']));
  perform public.log_workout(pg_temp.entreno(now() - interval '1 day', jsonb_build_object('exercise_id', v_par)));
  reset role;
  insert into ctx values ('beto_routine', v_rid::text);

  perform pg_temp.u('c9');
  perform public.log_workout(pg_temp.entreno(now() - interval '1 day'));
  reset role;
end;
$$;

do $$
declare v text; v_ana text := pg_temp.uid('a9'); v_beto text := pg_temp.uid('b9'); r record;
  v_before_beto int; v_before_caro int; v_left bigint;
begin
  -- Permisos: anónimo y sin sesión no pueden.
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  v := pg_temp.intenta('select public.delete_my_account()');
  assert v like '42501%', format('5a: anon no debía borrar cuentas; dio %s', v);
  reset role;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  v := pg_temp.intenta('select public.delete_my_account()');
  assert v like '42501%', format('5b: sin sesión debía dar 42501; dio %s', v);
  reset role;
  assert (select count(*) from auth.users where id = v_ana::uuid) = 1, '5c: nada debía borrarse sin sesión';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where proname = 'delete_my_account'),
    '5d: delete_my_account debe ser SECURITY DEFINER con search_path vacío';
  assert not has_function_privilege('anon', 'public.delete_my_account()', 'execute'), '5e: anon tiene EXECUTE';

  select (select count(*) from public.workout_logs where user_id = v_beto::uuid)
       , (select count(*) from public.workout_logs where user_id = pg_temp.uid('c9')::uuid)
    into v_before_beto, v_before_caro;

  -- Ana borra su cuenta.
  perform pg_temp.u('a9');
  perform public.delete_my_account();
  reset role;

  assert not exists (select 1 from auth.users where id = v_ana::uuid), '5f: auth.users de Ana sigue';
  assert not exists (select 1 from public.profiles where id = v_ana::uuid), '5g: el perfil de Ana sigue';
  assert not exists (select 1 from public.health_profiles where user_id = v_ana::uuid), '5h: salud de Ana sigue';
  assert not exists (select 1 from public.workout_logs where user_id = v_ana::uuid), '5i: entrenamientos de Ana siguen';
  assert not exists (select 1 from public.routines where user_id = v_ana::uuid), '5j: rutinas de Ana siguen';
  assert not exists (select 1 from public.exercise_preferences where user_id = v_ana::uuid), '5k: preferencias de Ana siguen';
  assert not exists (select 1 from public.partner_links where requester_id = v_ana::uuid or partner_id = v_ana::uuid),
    '5l: el vínculo de pareja de Ana sigue';
  assert not exists (select 1 from public.exercises where id = (select val from ctx where k = 'priv')),
    '5m: el ejercicio propio sin uso ajeno debía borrarse';
  assert not exists (select 1 from public.exercises where owner_id = v_ana::uuid), '5n: quedan ejercicios a nombre de Ana';
  -- Traspaso a Beto.
  select owner_id, visibility, images, name into r from public.exercises where id = (select val from ctx where k = 'par');
  assert r.owner_id = v_beto::uuid and r.visibility = 'personal' and r.images = '{}', '5o: el ejercicio de pareja debía pasar a Beto, personal y sin imágenes';
  assert r.name = 'Remo compartido', format('5p: nombre sin choque debía conservarse; es %s', r.name);
  select owner_id, name into r from public.exercises where id = (select val from ctx where k = 'clash');
  assert r.owner_id = v_beto::uuid and r.name = 'Remo chocante (traspasado)', format('5q: el nombre en choque debía renombrarse; es %s', r.name);
  -- Beto y Caro intactos.
  assert exists (select 1 from public.routines where id = (select val from ctx where k = 'beto_routine')::uuid),
    '5r: la rutina de Beto debía conservarse';
  assert (select count(*) from public.routine_exercises re join public.routine_days d on d.id = re.day_id
          where d.routine_id = (select val from ctx where k = 'beto_routine')::uuid) = 3, '5s: la rutina de Beto perdió ejercicios';
  assert (select count(*) from public.workout_logs where user_id = v_beto::uuid) = v_before_beto and v_before_beto >= 1,
    '5t: los entrenamientos de Beto cambiaron';
  assert (select count(*) from public.workout_logs where user_id = pg_temp.uid('c9')::uuid) = v_before_caro and v_before_caro = 1,
    '5u: los entrenamientos de Caro cambiaron';
  assert exists (select 1 from public.profiles where id = v_beto::uuid) and exists (select 1 from public.profiles where id = pg_temp.uid('c9')::uuid),
    '5v: perfiles ajenos alterados';
  -- Beto ve y puede usar su ejercicio traspasado.
  perform pg_temp.u('b9');
  assert (select count(*) from public.exercises where owner_id = auth.uid()) = 3, '5w: Beto debía tener 3 ejercicios propios';
  reset role;

  -- Ninguna tabla de public conserva filas del uid borrado (recorrido por catálogo), audit_log incluido.
  for r in
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
      and c.column_name in ('user_id', 'owner_id', 'requester_id', 'partner_id', 'from_user', 'to_user',
                            'shared_from', 'changed_by')
      and c.data_type = 'uuid'
  loop
    execute format('select count(*) from public.%I where %I = $1', r.table_name, r.column_name)
      into v_left using v_ana::uuid;
    assert v_left = 0, format('5x: public.%s.%s conserva %s fila(s) de la cuenta borrada', r.table_name, r.column_name, v_left);
  end loop;
  assert (select count(*) from public.audit_log where owner_id = v_ana::uuid) = 0, '5y: audit_log conserva filas de Ana';
  assert (select count(*) from public.profiles where id = v_ana::uuid) = 0, '5z: profiles conserva a Ana';
end;
$$;

select 'OK: pruebas de límites y borrado de cuenta (025) superadas' as resultado;
rollback;
