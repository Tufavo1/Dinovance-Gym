-- Pruebas de la migración 030 (implementos propios y edición completa de rutinas), con DATOS SINTÉTICOS.
--   1. own_gear: aislamiento por RLS, DELETE directo revocado, validaciones del nombre, cuota de 50.
--   2. Códigos 'propio:' en health_profiles.place_equipment y en ejercicios propios (required_gear): solo los de
--      la propia persona.
--   3. delete_own_gear: bloquea si un ejercicio lo usa; si no, lo quita de place_equipment.
--   4. update_routine: conserva el historial (ids de día), reordena días, quita días, no cambia la rutina activa,
--      aislamiento y validaciones.
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'implementos.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Implementos ' || x.n)
from (values ('e1', 'ana'), ('e2', 'beto')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Implementos ' || x.n
from (values ('e1', 'ana'), ('e2', 'beto')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles)
values ('synthetic-gear-a', 'Synthetic Gear Press A', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}'),
       ('synthetic-gear-b', 'Synthetic Gear Press B', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}')
on conflict (id) do nothing;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.uid(p_k text) returns text language sql as $$
  select '00000000-0000-4000-a000-0000000000' || p_k $$;
create function pg_temp.u(p_k text) returns void language sql as $$
  select pg_temp.login(pg_temp.uid(p_k)::uuid) $$;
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
create function pg_temp.ej(p_k text, p_gear jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', 'Aductores del gym', 'category', 'strength', 'equipment', 'machine', 'primary_muscle', 'adductors',
    'secondary_muscles', '[]'::jsonb, 'movement_pattern', 'traccion_horizontal',
    'instructions', jsonb_build_array('Ajusta el respaldo.'), 'images', '[]'::jsonb,
    'visibility', 'personal', 'required_gear', p_gear) $$;
create function pg_temp.rutina(p_days jsonb, p_name text default 'Rutina de prueba') returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'goal', 'ganar_musculo', 'days_per_week', jsonb_array_length(p_days),
                            'place', 'otro_gimnasio', 'notes', null, 'days', p_days) $$;
create function pg_temp.dia(p_idx int, p_name text, p_exs text[], p_id text default null) returns jsonb language sql as $$
  select jsonb_build_object('day_index', p_idx, 'name', p_name, 'estimated_minutes', 30, 'objective', null,
    'exercises', coalesce((select jsonb_agg(jsonb_build_object(
        'exercise_id', e, 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))
      from unnest(p_exs) as e), '[]'::jsonb)) || case when p_id is null then '{}'::jsonb else jsonb_build_object('id', p_id) end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ctx (k text primary key, val text);
grant all on ctx to authenticated, anon;
reset role;

-- =====================================================================================
-- 1. own_gear: aislamiento, validaciones y cuota
-- =====================================================================================
do $$
declare v text; v_id uuid; n int;
begin
  perform pg_temp.u('e1');
  insert into public.own_gear (name) values ('Máquina de aductores') returning id into v_id;
  insert into ctx values ('gear_a', v_id::text);
  assert (select count(*) from public.own_gear) = 1, '1a: Ana no ve su implemento';
  reset role;

  perform pg_temp.u('e2');
  assert (select count(*) from public.own_gear) = 0, '1b: Beto ve implementos de Ana';
  v := pg_temp.intenta($q$ insert into public.own_gear (user_id, name) values ('00000000-0000-4000-a000-0000000000e1', 'Suplantado') $q$);
  assert v like '42501%', '1c: Beto inserta a nombre de Ana: ' || v;
  update public.own_gear set name = 'Robado' where id = v_id;
  get diagnostics n = row_count;
  assert n = 0, '1d: Beto modifica el implemento de Ana';
  v := pg_temp.intenta('delete from public.own_gear where id = ''' || v_id || '''');
  assert v like '42501%', '1e: el DELETE directo debe estar revocado: ' || v;
  v := pg_temp.intenta('select public.delete_own_gear(''' || v_id || ''')');
  assert v like 'P0002%', '1f: Beto borra el implemento de Ana: ' || v;
  reset role;
  assert (select name from public.own_gear where id = v_id) = 'Máquina de aductores', '1g: cambió el nombre';

  perform pg_temp.anonimo();
  v := pg_temp.intenta('select count(*) from public.own_gear');
  assert v like '42501%', '1h: anon lee own_gear: ' || v;
  v := pg_temp.intenta('select public.delete_own_gear(gen_random_uuid())');
  assert v like '42501%', '1i: anon ejecuta delete_own_gear: ' || v;
  reset role;

  -- Validaciones del nombre.
  perform pg_temp.u('e1');
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values ('') $q$) like '23514%', '1j: nombre vacío';
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values (repeat('x', 41)) $q$) like '23514%', '1k: 41 caracteres';
  assert pg_temp.intenta('insert into public.own_gear (name) values (''a'' || chr(7))') like '23514%', '1l: carácter de control';
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values (' espacio') $q$) like '23514%', '1m: espacios en los bordes';
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values (repeat('x', 40)) $q$) = 'sin error', '1n: 40 caracteres es válido';
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values ('MÁQUINA DE ADUCTORES') $q$) like '23505%'
         or pg_temp.intenta($q$ insert into public.own_gear (name) values ('máquina de aductores') $q$) like '23505%',
    '1o: el nombre debe ser único sin distinguir mayúsculas';
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values ('maquina de aductores') $q$) = 'sin error',
    '1p: sin tildes es otro nombre (la unicidad solo ignora mayúsculas)';
  reset role;
  -- Beto puede repetir el nombre de Ana (único por persona).
  perform pg_temp.u('e2');
  assert pg_temp.intenta($q$ insert into public.own_gear (name) values ('Máquina de aductores') $q$) = 'sin error', '1q: único por persona';
  reset role;
end;
$$;

-- Cuota: máximo 50 por persona (DG010). Ana ya tiene 3; se completan 47 y el 51.º se rechaza.
do $$
declare v text;
begin
  perform pg_temp.u('e1');
  insert into public.own_gear (name) select 'Implemento ' || g from generate_series(1, 47) g;
  assert (select count(*) from public.own_gear) = 50, '1r: debían ser 50';
  v := pg_temp.intenta($q$ insert into public.own_gear (name) values ('Uno de más') $q$);
  assert v like 'DG010%', '1s: el 51.º implemento debía rechazarse con DG010: ' || v;
  reset role;
  -- Se liberan para no estorbar el resto.
  delete from public.own_gear where user_id = pg_temp.uid('e1')::uuid and name like 'Implemento %';
  delete from public.own_gear where user_id = pg_temp.uid('e1')::uuid and name = 'maquina de aductores';
  delete from public.own_gear where user_id = pg_temp.uid('e1')::uuid and name = repeat('x', 40);
end;
$$;

-- =====================================================================================
-- 2. Códigos 'propio:' en place_equipment y en ejercicios propios
-- =====================================================================================
do $$
declare v text; v_a text; v_b text;
begin
  perform pg_temp.u('e2');
  select id::text into v_b from public.own_gear limit 1;
  reset role;
  insert into ctx values ('gear_b', v_b);
  v_a := (select val from ctx where k = 'gear_a');

  perform pg_temp.u('e1');
  insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('e1')::uuid, true);
  -- Un implemento propio válido en place_equipment.
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''smartfit'', jsonb_build_array(''barra'', ''propio:' || v_a || '''))');
  assert v = 'sin error', '2a: código propio válido rechazado: ' || v;
  -- Del implemento de OTRA persona, inexistente o mal formado: 22023.
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''casa'', jsonb_build_array(''propio:' || v_b || '''))');
  assert v like '22023%', '2b: implemento de otra persona aceptado: ' || v;
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''casa'', jsonb_build_array(''propio:00000000-0000-4000-a000-000000000999''))');
  assert v like '22023%', '2c: implemento inexistente aceptado: ' || v;
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''casa'', jsonb_build_array(''propio:../x''))');
  assert v like '22023%', '2d: código mal formado aceptado: ' || v;
  -- Los códigos normales no se tocan.
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''casa'', jsonb_build_array(''barra'', ''mancuernas''))');
  assert v = 'sin error', '2e: código normal rechazado: ' || v;
  -- save_onboarding también pasa por el disparador.
  v := pg_temp.intenta('select public.save_onboarding(jsonb_build_object(''place_equipment'', jsonb_build_object(''casa'', jsonb_build_array(''propio:' || v_b || '''))), null)');
  assert v like '22023%', '2f: save_onboarding aceptó un implemento ajeno: ' || v;
  v := pg_temp.intenta('update public.health_profiles set place_equipment = jsonb_build_object(''smartfit'', jsonb_build_array(''barra'', ''propio:' || v_a || '''))');
  assert v = 'sin error', '2g: no se pudo volver a marcar el implemento propio';
  reset role;

  -- Ejercicios propios con required_gear.
  perform pg_temp.u('e1');
  v := pg_temp.intenta('select public.create_own_exercise(pg_temp.ej(''e1'', jsonb_build_array(''propio:' || v_b || ''')))');
  assert v like '22023%', '2h: ejercicio con implemento ajeno: ' || v;
  v := pg_temp.intenta('select public.create_own_exercise(pg_temp.ej(''e1'', jsonb_build_array(''barra'')))');
  assert v like '22023%', '2i: un código que no es propio no se acepta en required_gear: ' || v;
  v := pg_temp.intenta('select public.create_own_exercise(pg_temp.ej(''e1'', jsonb_build_array(''propio:' || v_a || ''', ''propio:' || v_a || ''', ''propio:' || v_a || ''', ''propio:' || v_a || ''')))');
  assert v like '22023%', '2j: más de 3 implementos: ' || v;
  v := pg_temp.intenta('select public.create_own_exercise(pg_temp.ej(''e1'', jsonb_build_object(''a'', 1)))');
  assert v like '22023%', '2k: required_gear que no es lista: ' || v;
  insert into ctx values ('ej', public.create_own_exercise(pg_temp.ej('e1', jsonb_build_array('propio:' || v_a))));
  assert (select required_gear from public.exercises where id = (select val from ctx where k = 'ej')) = array['propio:' || v_a],
    '2l: el ejercicio no guardó el implemento';
  -- Sin implementos: required_gear queda null (igual que el catálogo).
  assert (select count(*) from public.exercises where owner_id = pg_temp.uid('e1')::uuid and required_gear is null) = 0, '2m: precondición';
  perform public.create_own_exercise(pg_temp.ej('e1', '[]'::jsonb) || '{"name": "Sin implemento"}');
  assert (select required_gear from public.exercises where name = 'Sin implemento') is null, '2n: required_gear vacío debe ser null';
  reset role;
  -- Beto no puede editar el ejercicio de Ana con un implemento suyo (el ejercicio no es de él).
  perform pg_temp.u('e2');
  v := pg_temp.intenta('select public.update_own_exercise(''' || (select val from ctx where k = 'ej') || ''', pg_temp.ej(''e2'', jsonb_build_array(''propio:' || v_b || ''')))');
  assert v like 'P0002%', '2o: Beto edita el ejercicio de Ana: ' || v;
  reset role;
end;
$$;

-- =====================================================================================
-- 3. delete_own_gear
-- =====================================================================================
do $$
declare v text; v_a text := (select val from ctx where k = 'gear_a'); v_ex text := (select val from ctx where k = 'ej'); pe jsonb;
begin
  perform pg_temp.u('e1');
  v := pg_temp.intenta('select public.delete_own_gear(''' || v_a || ''')');
  assert v like 'DG011%', '3a: con un ejercicio que lo usa se debe bloquear (DG011): ' || v;
  assert exists (select 1 from public.own_gear where id = v_a::uuid), '3b: se borró a pesar del bloqueo';
  -- Se quita del ejercicio y entonces sí se borra, y desaparece de place_equipment.
  perform public.update_own_exercise(v_ex, pg_temp.ej('e1', '[]'::jsonb));
  assert (select required_gear from public.exercises where id = v_ex) is null, '3c: required_gear no se vació';
  update public.health_profiles set place_equipment = jsonb_build_object(
    'smartfit', jsonb_build_array('barra', 'propio:' || v_a), 'casa', jsonb_build_array('propio:' || v_a), 'plaza', '[]'::jsonb);
  perform public.delete_own_gear(v_a::uuid);
  select place_equipment into pe from public.health_profiles;
  assert pe = jsonb_build_object('smartfit', jsonb_build_array('barra'), 'casa', '[]'::jsonb, 'plaza', '[]'::jsonb),
    '3d: place_equipment quedó incoherente: ' || pe::text;
  assert not exists (select 1 from public.own_gear where id = v_a::uuid), '3e: no se borró';
  assert pg_temp.intenta('select public.delete_own_gear(''' || v_a || ''')') like 'P0002%', '3f: segundo borrado';
  reset role;
end;
$$;

-- =====================================================================================
-- 4. update_routine
-- =====================================================================================
do $$
declare
  v text; r_act uuid; r_ina uuid; d1 uuid; d2 uuid; d3 uuid; w uuid;
  rr jsonb;
begin
  perform pg_temp.u('e1');
  -- Rutina inactiva primero, luego la activa (save_routine deja activa la última).
  r_ina := public.save_routine(pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, 'Inactiva', array['synthetic-gear-a'])), 'Inactiva'));
  r_act := public.save_routine(pg_temp.rutina(jsonb_build_array(
    pg_temp.dia(1, 'Día 1 · Pecho', array['synthetic-gear-a', 'synthetic-gear-b']),
    pg_temp.dia(2, 'Día 2 · Espalda', array['synthetic-gear-b'])), 'Activa'));
  assert (select is_active from public.routines where id = r_act) and not (select is_active from public.routines where id = r_ina), '4a: precondición';
  select id into d1 from public.routine_days where routine_id = r_act and day_index = 1;
  select id into d2 from public.routine_days where routine_id = r_act and day_index = 2;
  insert into public.workout_logs (id, routine_day_id, started_at, finished_at)
    values (gen_random_uuid(), d1, now() - interval '2 hours', now() - interval '1 hour')
    returning id into w;
  insert into public.workout_logs (routine_day_id, started_at, finished_at)
    values (d2, now() - interval '4 hours', now() - interval '3 hours');
  insert into ctx values ('r_act', r_act::text), ('r_ina', r_ina::text), ('d1', d1::text), ('d2', d2::text), ('w', w::text);

  -- Intercambia el orden de los días, renombra, cambia ejercicios del día 1 y agrega un día nuevo; quita el día 2.
  perform public.update_routine(r_act, pg_temp.rutina(jsonb_build_array(
      pg_temp.dia(2, 'Día 2 · Pecho renombrado', array['synthetic-gear-b'], d1::text),
      pg_temp.dia(1, 'Día 1 · Nuevo', array['synthetic-gear-a', 'synthetic-gear-b'])), 'Activa editada'));
  assert (select name from public.routines where id = r_act) = 'Activa editada', '4b: nombre';
  assert (select is_active from public.routines where id = r_act), '4c: la rutina activa dejó de estar activa';
  assert not (select is_active from public.routines where id = r_ina), '4d: otra rutina quedó activa';
  assert (select count(*) from public.routine_days where routine_id = r_act) = 2, '4e: debían quedar 2 días';
  assert (select day_index from public.routine_days where id = d1) = 2 and (select name from public.routine_days where id = d1) = 'Día 2 · Pecho renombrado',
    '4f: el día 1 conservó su id y pasó a ser el 2';
  assert (select count(*) from public.routine_exercises where day_id = d1) = 1, '4g: ejercicios del día reemplazados';
  assert not exists (select 1 from public.routine_days where id = d2), '4h: el día quitado debía borrarse';
  assert (select routine_day_id from public.workout_logs where id = w) = d1, '4i: el entrenamiento perdió su día';
  assert (select count(*) from public.workout_logs where routine_day_id is null) = 1, '4j: solo el del día borrado queda sin día';
  select id into d3 from public.routine_days where routine_id = r_act and day_index = 1;
  assert d3 <> d1 and d3 <> d2, '4k: el día nuevo necesita un id nuevo';
  assert (select count(*) from public.routine_exercises where day_id = d3) = 2, '4l: ejercicios del día nuevo';
  assert (select days_per_week from public.routines where id = r_act) = 2, '4m: days_per_week';

  -- Se puede editar una rutina inactiva sin activarla.
  perform public.update_routine(r_ina, pg_temp.rutina(jsonb_build_array(
      pg_temp.dia(1, 'Inactiva editada', array['synthetic-gear-b'], (select id::text from public.routine_days where routine_id = r_ina))), 'Inactiva 2'));
  assert not (select is_active from public.routines where id = r_ina), '4n: editar una inactiva la activó';
  assert (select is_active from public.routines where id = r_act), '4o: editar una inactiva desactivó la activa';

  -- Round-trip: reenviar tal cual (mismos ids) deja el mismo contenido.
  select jsonb_build_object('name', r.name, 'goal', r.goal, 'days_per_week', r.days_per_week, 'place', r.place, 'notes', r.notes,
    'days', (select jsonb_agg(jsonb_build_object('id', d.id, 'day_index', d.day_index, 'name', d.name,
        'estimated_minutes', d.estimated_minutes, 'objective', d.objective,
        'exercises', (select coalesce(jsonb_agg(jsonb_build_object('exercise_id', e.exercise_id, 'sets', e.sets,
            'reps_min', e.reps_min, 'reps_max', e.reps_max, 'rest_seconds', e.rest_seconds, 'notes', e.notes) order by e.position), '[]'::jsonb)
          from public.routine_exercises e where e.day_id = d.id)) order by d.day_index)
      from public.routine_days d where d.routine_id = r.id))
    into rr from public.routines r where r.id = r_act;
  perform public.update_routine(r_act, rr);
  assert (select count(*) from public.routine_days where routine_id = r_act) = 2 and exists (select 1 from public.routine_days where id = d1),
    '4p: el round-trip cambió los días';
  reset role;
end;
$$;

-- Validaciones y aislamiento.
do $$
declare
  v text; r_act uuid := (select val from ctx where k = 'r_act')::uuid; d1 uuid := (select val from ctx where k = 'd1')::uuid;
  r_ina uuid := (select val from ctx where k = 'r_ina')::uuid;
  eight jsonb; sixteen text[];
begin
  perform pg_temp.u('e2');
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''synthetic-gear-a'']))))');
  assert v like 'P0002%', '4q: Beto edita la rutina de Ana: ' || v;
  reset role;

  perform pg_temp.u('e1');
  -- Un id de día de OTRA rutina (de la misma persona) se rechaza.
  v := pg_temp.intenta('select public.update_routine(''' || r_ina || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''synthetic-gear-a''], ''' || d1 || '''))))');
  assert v like 'P0002%', '4r: día de otra rutina: ' || v;
  -- Día repetido.
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''synthetic-gear-a''], ''' || d1 || '''), pg_temp.dia(2, ''y'', array[''synthetic-gear-a''], ''' || d1 || '''))))');
  assert v like '22023%', '4s: mismo id de día dos veces: ' || v;
  -- day_index repetido.
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''synthetic-gear-a'']), pg_temp.dia(1, ''y'', array[''synthetic-gear-a'']))))');
  assert v like '22023%', '4t: day_index repetido: ' || v;
  -- 0 y 8 días.
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(''[]''::jsonb))');
  assert v like '22023%', '4u: 0 días: ' || v;
  select jsonb_agg(pg_temp.dia(g, 'D' || g, array['synthetic-gear-a'])) into eight from generate_series(1, 8) g;
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(''' || eight::text || '''::jsonb))');
  assert v like '22023%', '4v: 8 días: ' || v;
  -- 16 ejercicios en un día.
  select array_agg('synthetic-gear-a'::text) into sixteen from generate_series(1, 16);
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', ''' || sixteen::text || '''::text[]))))');
  assert v like '22023%', '4w: 16 ejercicios: ' || v;
  -- Nombre vacío y ejercicio inexistente (la clave foránea aborta TODO).
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''synthetic-gear-a''])), ''   ''))');
  assert v like '22023%', '4x: nombre vacío: ' || v;
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', pg_temp.rutina(jsonb_build_array(pg_temp.dia(1, ''x'', array[''no-existe-este-ejercicio'']))))');
  assert v like '22023%', '4y: ejercicio inexistente: ' || v;
  -- Atomicidad: tras los intentos fallidos la rutina sigue intacta.
  assert (select name from public.routines where id = r_act) = 'Activa editada' and (select count(*) from public.routine_days where routine_id = r_act) = 2,
    '4z: un intento fallido cambió la rutina';
  assert exists (select 1 from public.routine_days where id = d1), '4z2: se perdió un día por un intento fallido';
  reset role;

  perform pg_temp.anonimo();
  v := pg_temp.intenta('select public.update_routine(''' || r_act || ''', ''{}''::jsonb)');
  assert v like '42501%', '4z3: anon ejecuta update_routine: ' || v;
  reset role;
end;
$$;

-- Veto de seguridad del servidor, day_index equivalente ("1" y "01") y exportación.
do $$
declare
  v text; r uuid := (select val from ctx where k = 'r_act')::uuid; before_days text; before_ex text; e jsonb;
begin
  perform pg_temp.u('e1');
  select string_agg(id::text || name || day_index, ',' order by id) into before_days from public.routine_days where routine_id = r;
  select string_agg(re.id::text, ',' order by re.id) into before_ex from public.routine_exercises re
    join public.routine_days d on d.id = re.day_id where d.routine_id = r;

  -- (a) Una lesión de rodilla bloquea Leg_Press en el servidor: error y NADA cambia (rollback completo).
  insert into public.injury_records (body_area, kind, description) values ('rodilla', 'lesion', 'LESION-SINTETICA-GEAR');
  v := pg_temp.intenta('select public.update_routine(''' || r || ''', pg_temp.rutina(jsonb_build_array(
        pg_temp.dia(1, ''Renombrado'', array[''synthetic-gear-a'']), pg_temp.dia(2, ''Con veto'', array[''Leg_Press''])), ''Cambiada''))');
  assert v like '22023%', '5a: el veto por lesión debía dar 22023: ' || v;
  assert (select name from public.routines where id = r) = 'Activa editada', '5a2: cambió el nombre pese al veto';
  assert (select string_agg(id::text || name || day_index, ',' order by id) from public.routine_days where routine_id = r) = before_days,
    '5a3: cambiaron los días pese al veto';
  assert (select string_agg(re.id::text, ',' order by re.id) from public.routine_exercises re
          join public.routine_days d on d.id = re.day_id where d.routine_id = r) = before_ex, '5a4: cambiaron los ejercicios pese al veto';
  delete from public.injury_records where description = 'LESION-SINTETICA-GEAR';

  -- (b) day_index "1" y "01" son el mismo día: error y la rutina queda intacta.
  v := pg_temp.intenta('select public.update_routine(''' || r || ''', pg_temp.rutina(jsonb_build_array(
        jsonb_set(pg_temp.dia(1, ''A'', array[''synthetic-gear-a'']), ''{day_index}'', ''"1"''),
        jsonb_set(pg_temp.dia(2, ''B'', array[''synthetic-gear-a'']), ''{day_index}'', ''"01"''))))');
  assert v <> 'sin error', '5b: "1" y "01" debían rechazarse';
  assert (select string_agg(id::text || name || day_index, ',' order by id) from public.routine_days where routine_id = r) = before_days,
    '5b2: la rutina cambió';

  -- (c) La exportación incluye mis implementos y no los de otra cuenta.
  insert into public.own_gear (name) values ('Implemento exportable de Ana');
  e := public.export_my_data();
  assert jsonb_array_length(e -> 'own_gear') = 1 and e -> 'own_gear' -> 0 ->> 'name' = 'Implemento exportable de Ana',
    '5c: export de Ana sin su implemento';
  assert not (e -> 'own_gear' -> 0 ? 'user_id') and e -> 'own_gear' -> 0 ? 'id' and e -> 'own_gear' -> 0 ? 'created_at', '5c2: forma de own_gear';
  reset role;
  perform pg_temp.u('e2');
  e := public.export_my_data();
  assert not exists (select 1 from jsonb_array_elements(e -> 'own_gear') g where g ->> 'name' = 'Implemento exportable de Ana'),
    '5d: Beto exporta el implemento de Ana';
  assert jsonb_array_length(e -> 'own_gear') = 1, '5e: Beto debía exportar solo el suyo';
  reset role;
end;
$$;

select 'OK: pruebas de implementos propios y edición de rutinas (030) superadas' as resultado;
rollback;
