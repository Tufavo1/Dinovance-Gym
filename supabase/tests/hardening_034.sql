-- Pruebas de la migración 034 (endurecimiento de la auditoría de seguridad VULN-002, 003, 006, 010, 011, 014 y la
-- guarda del consentimiento de salud), con DATOS SINTÉTICOS. Todo corre en una transacción que termina en ROLLBACK.
--   A*: VULN-002  el metadato de registro se copia al perfil y se limpia de auth.users (no queda en el JWT).
--   B*: VULN-003  topes de longitud en columnas de escritura directa (23514) y barrido de columnas sin tope.
--   C*: VULN-006  alias de publicación: solo letras latinas, sin homógrafos; lista de bloqueo tras normalizar.
--   D*: VULN-010  correo enmascarado en la invitación entrante y tope diario de invitaciones por emisor.
--   F*: VULN-011  borrar la cuenta anonimiza el nombre en las rutinas compartidas con la pareja.
--   G*: VULN-014  privilegios mínimos de authenticated.
--   H*: consentimiento de salud exigido por la base (DG012) sin romper save_onboarding ni el retiro.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.hard@example.test', now(), '{"full_name": "Ana Hardening"}'),
  ('00000000-0000-4000-a000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.hard@example.test', now(), '{"full_name": "Beto Hardening"}'),
  ('00000000-0000-4000-a000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'cata.hard@example.test', now(), '{"full_name": "Cata Hardening"}'),
  ('00000000-0000-4000-a000-0000000000c4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'dani.hard@example.test', now(), '{"full_name": "Dani Hardening"}'),
  ('00000000-0000-4000-a000-0000000000c5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'eli.hard@example.test', now(), '{"full_name": "Eli Hardening"}');

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-a000-0000000000' || p)::uuid $$;
create function pg_temp.admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end;
$$;

create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
-- Ejecuta SQL y devuelve el SQLSTATE del fallo ('ok' si no falla).
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
-- Evalúa una consulta escalar y devuelve su texto, o 'ERR:<sqlstate>' si falla.
create function pg_temp.q(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  return 'ERR:' || sqlstate;
end;
$$;
create function pg_temp.mk(p text) returns text language sql as $$
  select pg_temp.q(format('select public.mask_email(%L)', p))
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- =====================================================================================
-- A. VULN-002: el metadato de registro no se queda en auth.users
-- =====================================================================================
select pg_temp.admin();
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'meta.uno@example.test',
   '{"full_name": "Meta Uno", "phone": "+56911112222", "birth_date": "1990-05-05", "gender": "femenino",
     "weight_kg": 62.5, "height_cm": 168, "country": "Chile", "tema": "oscuro"}'),
  ('00000000-0000-4000-a000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'meta.dos@example.test',
   '{"full_name": "Meta Dos", "phone": "+56933334444", "birth_date": "1985-01-01", "gender": "masculino",
     "weight_kg": "80", "height_cm": "180", "country": "Perú"}'),
  ('00000000-0000-4000-a000-0000000000a3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'meta.tres@example.test', '{"full_name": "Meta Tres", "birth_date": "no-es-fecha", "weight_kg": "abc"}'),
  ('00000000-0000-4000-a000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'meta.cuatro@example.test', null);
do $$
declare
  v_p public.profiles;
  v_m jsonb;
  c_keys constant text[] := array['phone', 'birth_date', 'weight_kg', 'height_cm', 'gender', 'country', 'full_name'];
begin
  select * into v_p from public.profiles where id = pg_temp.u('a1');
  perform pg_temp.check('A1 el perfil recibe nombre, teléfono, nacimiento, sexo, peso, estatura y país del metadato',
    v_p.full_name = 'Meta Uno' and v_p.phone = '+56911112222' and v_p.birth_date = '1990-05-05'
    and v_p.gender = 'femenino' and v_p.weight_kg = 62.5 and v_p.height_cm = 168 and v_p.country = 'Chile',
    to_jsonb(v_p)::text);
  select raw_user_meta_data into v_m from auth.users where id = pg_temp.u('a1');
  perform pg_temp.check('A2 raw_user_meta_data ya no contiene datos personales ni de salud',
    not (v_m ?| c_keys), v_m::text);
  perform pg_temp.check('A3 lo que no es sensible (p. ej. "tema") se conserva', v_m ->> 'tema' = 'oscuro', v_m::text);
  -- Varias filas en una sola sentencia: cada perfil recibe SU metadato.
  select * into v_p from public.profiles where id = pg_temp.u('a2');
  perform pg_temp.check('A4 alta de varias filas a la vez: cada perfil recibe su propio metadato',
    v_p.full_name = 'Meta Dos' and v_p.phone = '+56933334444' and v_p.country = 'Perú' and v_p.weight_kg = 80,
    to_jsonb(v_p)::text);
  select raw_user_meta_data into v_m from auth.users where id = pg_temp.u('a2');
  perform pg_temp.check('A5 también limpia al insertar varias filas', not (v_m ?| c_keys), v_m::text);
  perform pg_temp.check('A6 un metadato mal formado igualmente crea el perfil (vacío)',
    exists (select 1 from public.profiles where id = pg_temp.u('a3') and full_name is null and birth_date is null));
  perform pg_temp.check('A7 sin metadato (null) también se crea el perfil',
    exists (select 1 from public.profiles where id = pg_temp.u('a4')));
  perform pg_temp.check('A8 el metadato de un usuario ya creado no se re-copia ni rompe un UPDATE posterior',
    pg_temp.sqlstate_of($q$update auth.users set raw_user_meta_data = '{"x": 1}'::jsonb where id = '00000000-0000-4000-a000-0000000000a1'$q$) = 'ok');
  -- F1: GoTrue hace, después del INSERT, un UPDATE con el metadato completo; la limpieza no puede quedar anulada.
  update auth.users set raw_user_meta_data =
    '{"full_name": "Meta Uno", "phone": "+56911112222", "birth_date": "1990-05-05", "gender": "femenino",
      "weight_kg": 62.5, "height_cm": 168, "country": "Chile", "tema": "oscuro"}'
    where id = pg_temp.u('a1');
  select raw_user_meta_data into v_m from auth.users where id = pg_temp.u('a1');
  perform pg_temp.check('A9 un UPDATE posterior con el metadato completo (como hace GoTrue) vuelve a quedar sin las 7 claves',
    not (v_m ?| c_keys) and v_m ->> 'tema' = 'oscuro', v_m::text);
  select * into v_p from public.profiles where id = pg_temp.u('a1');
  perform pg_temp.check('A10 y el perfil conserva los datos copiados al registrarse',
    v_p.full_name = 'Meta Uno' and v_p.phone = '+56911112222' and v_p.weight_kg = 62.5 and v_p.country = 'Chile', to_jsonb(v_p)::text);
end;
$$;

-- =====================================================================================
-- B. VULN-003: topes de longitud
-- =====================================================================================
select pg_temp.admin();
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, review_status)
values ('hard-ok', 'Hardening Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'verificado');
insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.u('c1'), true);
insert into public.routines (id, user_id, name) values ('00000000-0000-4000-a000-0000000d0001', pg_temp.u('c1'), 'Rutina de Ana');
insert into public.routine_days (id, routine_id, day_index, name)
values ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000d0001', 1, 'Día 1');
insert into public.workout_logs (id, user_id) values ('00000000-0000-4000-a000-0000000f0001', pg_temp.u('c1'));

select pg_temp.login(pg_temp.u('c1'));
do $$
declare
  c text;
  v_w constant text := '00000000-0000-4000-a000-0000000f0001';
  v_d constant text := '00000000-0000-4000-a000-0000000e0001';
begin
  perform pg_temp.check('B1 profiles.country de 61 falla con 23514',
    pg_temp.sqlstate_of(format($q$update public.profiles set country = %L where id = %L$q$, repeat('x', 61), pg_temp.u('c1'))) = '23514');
  perform pg_temp.check('B2 profiles.country de 60 y normal pasan',
    pg_temp.sqlstate_of(format($q$update public.profiles set country = %L where id = %L$q$, repeat('x', 60), pg_temp.u('c1'))) = 'ok'
    and pg_temp.sqlstate_of(format($q$update public.profiles set country = 'Chile' where id = %L$q$, pg_temp.u('c1'))) = 'ok');

  foreach c in array array['places', 'past_activities', 'sports'] loop
    perform pg_temp.check('B3 health_profiles.' || c || ' con 31 elementos falla con 23514',
      pg_temp.sqlstate_of(format($q$update public.health_profiles set %I = array_fill('x'::text, array[31]) where user_id = %L$q$, c, pg_temp.u('c1'))) = '23514');
    perform pg_temp.check('B4 health_profiles.' || c || ' con un elemento de 81 falla con 23514',
      pg_temp.sqlstate_of(format($q$update public.health_profiles set %I = array[%L] where user_id = %L$q$, c, repeat('x', 81), pg_temp.u('c1'))) = '23514');
    perform pg_temp.check('B5 health_profiles.' || c || ' con 30 elementos de 80 y valores normales pasan',
      pg_temp.sqlstate_of(format($q$update public.health_profiles set %I = array_fill(%L::text, array[30]) where user_id = %L$q$, c, repeat('x', 80), pg_temp.u('c1'))) = 'ok'
      and pg_temp.sqlstate_of(format($q$update public.health_profiles set %I = array['casa', 'natación'] where user_id = %L$q$, c, pg_temp.u('c1'))) = 'ok');
  end loop;
  perform pg_temp.check('B6 health_profiles.place_equipment sobredimensionado falla con 23514',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set place_equipment = jsonb_build_object('casa', jsonb_build_array(%L)) where user_id = %L$q$, repeat('x', 9000), pg_temp.u('c1'))) = '23514');
  perform pg_temp.check('B6b place_equipment normal pasa',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set place_equipment = '{"casa": ["mancuernas"]}'::jsonb where user_id = %L$q$, pg_temp.u('c1'))) = 'ok');

  perform pg_temp.check('B7 injury_records.body_area de 61 falla con 23514',
    pg_temp.sqlstate_of(format($q$insert into public.injury_records (body_area, kind) values (%L, 'lesion')$q$, repeat('x', 61))) = '23514');
  perform pg_temp.check('B7b body_area normal pasa',
    pg_temp.sqlstate_of($q$insert into public.injury_records (body_area, kind) values ('rodilla', 'lesion')$q$) = 'ok');

  perform pg_temp.check('B8 routines.goal de 121 falla con 23514',
    pg_temp.sqlstate_of(format($q$update public.routines set goal = %L where id = '00000000-0000-4000-a000-0000000d0001'$q$, repeat('x', 121))) = '23514');
  perform pg_temp.check('B9 routines.place de 121 falla con 23514',
    pg_temp.sqlstate_of(format($q$update public.routines set place = %L where id = '00000000-0000-4000-a000-0000000d0001'$q$, repeat('x', 121))) = '23514');
  perform pg_temp.check('B9b routines.goal y place de 120 / normales pasan',
    pg_temp.sqlstate_of(format($q$update public.routines set goal = %L, place = %L where id = '00000000-0000-4000-a000-0000000d0001'$q$, repeat('x', 120), repeat('y', 120))) = 'ok'
    and pg_temp.sqlstate_of($q$update public.routines set goal = 'ganar_musculo', place = 'casa' where id = '00000000-0000-4000-a000-0000000d0001'$q$) = 'ok');

  perform pg_temp.check('B10 fitness_goals.measure_kind de 61 falla con 23514',
    pg_temp.sqlstate_of(format($q$insert into public.fitness_goals (kind, title, target_value, measure_kind) values ('medida', 'Meta', 1, %L)$q$, repeat('x', 61))) = '23514');
  perform pg_temp.check('B10b measure_kind normal pasa',
    pg_temp.sqlstate_of($q$insert into public.fitness_goals (kind, title, target_value, measure_kind) values ('medida', 'Meta', 1, 'cintura')$q$) = 'ok');

  -- exercise_id (text) de 81 caracteres: falla con 23514 en cada tabla de escritura directa.
  perform pg_temp.check('B11a adaptation_decisions.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.adaptation_decisions (exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
      values (%L, 'mantener', 'r', 'proxima', '{}', '{}', '{}', 'j', 'v')$q$, repeat('x', 81))) = '23514');
  perform pg_temp.check('B11b exercise_load_settings.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.exercise_load_settings (exercise_id) values (%L)$q$, repeat('x', 81))) = '23514');
  -- exercise_one_rm: la política de INSERT (RLS) responde antes que el CHECK; se verifica la restricción en el catálogo.
  perform pg_temp.check('B11c exercise_one_rm.exercise_id de 81: restricción validada con tope 80',
    exists (select 1 from pg_constraint k where k.conrelid = 'public.exercise_one_rm'::regclass and k.contype = 'c' and k.convalidated
            and pg_get_constraintdef(k.oid) like '%char_length(exercise_id) <= 80%'));
  perform pg_temp.check('B11d exercise_preferences.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.exercise_preferences (exercise_id) values (%L)$q$, repeat('x', 81))) = '23514');
  perform pg_temp.check('B11e exercise_ratings.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.exercise_ratings (workout_id, exercise_id, rating) values (%L, %L, 3)$q$, v_w, repeat('x', 81))) = '23514');
  perform pg_temp.check('B11f load_recommendations.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.load_recommendations (exercise_id, week_start, action, reason) values (%L, current_date, 'mantener', 'r')$q$, repeat('x', 81))) = '23514');
  -- routine_exercises: el disparador de seguridad (ejercicio desconocido) responde antes que el CHECK.
  perform pg_temp.check('B11g routine_exercises.exercise_id de 81: restricción validada con tope 80',
    exists (select 1 from pg_constraint k where k.conrelid = 'public.routine_exercises'::regclass and k.contype = 'c' and k.convalidated
            and pg_get_constraintdef(k.oid) like '%char_length(exercise_id) <= 80%'));
  perform pg_temp.check('B11h set_logs.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.set_logs (workout_id, exercise_id, set_number) values (%L, %L, 1)$q$, v_w, repeat('x', 81))) = '23514');
  perform pg_temp.check('B11i fitness_goals.exercise_id de 81',
    pg_temp.sqlstate_of(format($q$insert into public.fitness_goals (kind, exercise_id, title, target_value) values ('carga_ejercicio', %L, 'Meta', 1)$q$, repeat('x', 81))) = '23514');

  -- De 80 no es 23514 (puede fallar por la clave foránea) y un id normal pasa.
  perform pg_temp.check('B12 exercise_id de 80 no cae en el CHECK de longitud',
    pg_temp.sqlstate_of(format($q$insert into public.exercise_load_settings (exercise_id) values (%L)$q$, repeat('x', 80))) <> '23514'
    and pg_temp.sqlstate_of(format($q$insert into public.set_logs (workout_id, exercise_id, set_number) values (%L, %L, 1)$q$, v_w, repeat('x', 80))) <> '23514');
  perform pg_temp.check('B13 exercise_id normal pasa',
    pg_temp.sqlstate_of($q$insert into public.exercise_load_settings (exercise_id) values ('hard-ok')$q$) = 'ok'
    and pg_temp.sqlstate_of($q$insert into public.exercise_preferences (exercise_id) values ('hard-ok')$q$) = 'ok'
    and pg_temp.sqlstate_of($q$insert into public.exercise_one_rm (exercise_id, kg) values ('hard-ok', 50)$q$) = 'ok');
end;
$$;

-- Barrido: ninguna columna text, varchar o arreglo de una tabla con escritura de authenticated queda sin ninguna
-- restricción que la nombre (valores fijos, longitud, cardinalidad o tamaño).
select pg_temp.admin();
do $$
declare
  v_missing text;
begin
  select string_agg(c.table_name || '.' || c.column_name, ', ' order by c.table_name, c.column_name) into v_missing
  from information_schema.columns c
  join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
  where c.table_schema = 'public'
    and c.data_type in ('text', 'character varying', 'ARRAY', 'jsonb')
    and exists (select 1 from information_schema.role_table_grants g
                where g.table_schema = 'public' and g.table_name = c.table_name and g.grantee = 'authenticated'
                  and g.privilege_type in ('INSERT', 'UPDATE'))
    and not exists (select 1 from pg_constraint k
                    where k.conrelid = ('public.' || c.table_name)::regclass and k.contype = 'c'
                      and pg_get_constraintdef(k.oid) ~ ('\m' || c.column_name || '\M'))
    -- Excepciones revisadas a mano: identificadores internos de los que no hay riesgo de tamaño por otra vía.
    and (c.table_name, c.column_name) not in (('own_gear', 'id'));
  perform pg_temp.check('B14 ninguna columna text/arreglo/jsonb de escritura directa queda sin restricción', v_missing is null, v_missing);
end;
$$;

-- =====================================================================================
-- C. VULN-006: alias de publicación
-- =====================================================================================
select pg_temp.admin();
insert into public.routine_days (id, routine_id, day_index, name)
values ('00000000-0000-4000-a000-0000000e0002', '00000000-0000-4000-a000-0000000d0001', 2, 'Día 2');
insert into public.routine_exercises (day_id, exercise_id, position) values ('00000000-0000-4000-a000-0000000e0002', 'hard-ok', 1);
select pg_temp.login(pg_temp.u('c1'));
do $$
declare
  c_r constant text := '00000000-0000-4000-a000-0000000d0001';
  v text;
begin
  perform pg_temp.check('C1 alias con "о" cirílica (Dinоvance Oficial) falla con 22023',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', %L)$q$, c_r, 'Din' || chr(1086) || 'vance Oficial')) = '22023');
  perform pg_temp.check('C1b alias "Dinоvance" con "о" cirílica (sin la palabra Oficial) falla con 22023',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', %L)$q$, c_r, 'Din' || chr(1086) || 'vance')) = '22023');
  perform pg_temp.check('C2 alias con "а" cirílica (Аdmin) falla con 22023',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', %L)$q$, c_r, chr(1040) || 'dmin')) = '22023');
  perform pg_temp.check('C3 alias con emoji o símbolos falla con 22023',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', %L)$q$, c_r, 'Ana ' || chr(128170))) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'Ana<script>')$q$, c_r)) = '22023');
  perform pg_temp.check('C4 la lista de bloqueo se aplica tras normalizar (mayúsculas, tildes, espacios, puntos, guiones, dígitos)',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'D i n o v a n c e')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'OFICIAL')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'Ad-min')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'S0p0rte')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'Dinóvance')$q$, c_r)) = '22023');
  perform pg_temp.check('C4b la lista de bloqueo pliega l/I y 7 (admln, oficiaI, Sopor7e)',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'admln')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'oficiaI')$q$, c_r)) = '22023'
    and pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'Sopor7e')$q$, c_r)) = '22023');
  perform pg_temp.check('C5 alias normal (con tildes, ñ, dígitos, punto y guion) pasa',
    pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', 'Ana Muñoz-Pérez 2.0')$q$, c_r)) = 'ok');
  v := pg_temp.sqlstate_of(format($q$select public.publish_routine(%L, '{}', '', null)$q$, c_r));
  perform pg_temp.check('C6 alias vacío sigue siendo Anónimo (se republica la misma rutina)',
    v = 'ok' and (select alias from public.routine_publications where routine_id = c_r::uuid) = 'Anónimo',
    v || ' ' || coalesce((select alias from public.routine_publications where routine_id = c_r::uuid), '<null>'));
end;
$$;

-- =====================================================================================
-- D. VULN-010: correo enmascarado y tope diario de invitaciones
-- =====================================================================================
select pg_temp.admin();
do $$
begin
  perform pg_temp.check('D1 mask_email: correo normal', pg_temp.mk('jose@gmail.com') = 'jo***@g***.com', pg_temp.mk('jose@gmail.com'));
  perform pg_temp.check('D2 mask_email: parte local corta (1 o 2 letras)',
    pg_temp.mk('a@b.cl') = 'a***@b***.cl' and pg_temp.mk('ab@x.co') = 'a***@x***.co', pg_temp.mk('ab@x.co'));
  perform pg_temp.check('D3 mask_email: dominio con subdominios muestra solo la inicial y el último tramo',
    pg_temp.mk('maria.perez@mail.uchile.cl') = 'ma***@m***.cl', pg_temp.mk('maria.perez@mail.uchile.cl'));
  perform pg_temp.check('D4 mask_email: mayúsculas y espacios se normalizan',
    pg_temp.mk('  JOSE@Gmail.COM ') = 'jo***@g***.com', pg_temp.mk('  JOSE@Gmail.COM '));
  perform pg_temp.check('D5 mask_email: entradas inválidas devuelven null (sin @, vacío, null, dos @)',
    pg_temp.mk('sin-arroba') = '<null>' and pg_temp.mk('') = '<null>'
    and pg_temp.q('select public.mask_email(null)') = '<null>'
    and pg_temp.mk('a@b@c.com') = '<null>' and pg_temp.mk('@x.com') = '<null>' and pg_temp.mk('a@') = '<null>');
  perform pg_temp.check('D6 mask_email: dominio sin punto', pg_temp.mk('root@localhost') = 'ro***@l***', pg_temp.mk('root@localhost'));
  perform pg_temp.check('D7 mask_email no se ejecuta como authenticated ni anon',
    pg_temp.q($q$select (not has_function_privilege('authenticated', 'public.mask_email(text)', 'execute')
      and not has_function_privilege('anon', 'public.mask_email(text)', 'execute'))::text$q$) = 'true');
end;
$$;

select pg_temp.login(pg_temp.u('c1'));
do $$
declare
  v_id uuid;
begin
  v_id := public.invite_partner('beto.hard@example.test');
  perform pg_temp.check('D8 Ana invita a Beto', exists (select 1 from public.my_partner() m where m.i_invited and m.status = 'pendiente'));
end;
$$;
-- my_partner_v2 se lee como JSON para que la prueba falle (no aborte) si la función aún no existe.
create function pg_temp.pv2() returns jsonb language plpgsql as $$
declare v text;
begin
  execute 'select to_jsonb(m)::text from public.my_partner_v2() m limit 1' into v;
  return v::jsonb;
exception when others then
  return jsonb_build_object('error', sqlstate);
end;
$$;
grant execute on function pg_temp.pv2() to authenticated;
do $$
declare
  r jsonb := pg_temp.pv2();
begin
  perform pg_temp.check('D9 quien envió no recibe correo (invitación saliente)',
    r ? 'partner_email_masked' and r -> 'partner_email_masked' = 'null'::jsonb and (r ->> 'i_invited')::boolean, r::text);
  perform pg_temp.check('D9b my_partner() conserva su forma anterior (sin la columna nueva)',
    (select not (to_jsonb(m) ? 'partner_email_masked') and (to_jsonb(m) ? 'partner_name') from public.my_partner() m limit 1));
end;
$$;
select pg_temp.login(pg_temp.u('c2'));
do $$
declare
  r jsonb := pg_temp.pv2();
begin
  perform pg_temp.check('D10 la invitación entrante trae el correo del emisor enmascarado y su nombre',
    r ->> 'partner_email_masked' = 'an***@e***.test' and r ->> 'partner_name' = 'Ana Hardening' and not (r ->> 'i_invited')::boolean, r::text);
  perform pg_temp.check('D11 el resultado no contiene el correo completo ni su dominio completo',
    r ? 'partner_email_masked' and r::text not like '%ana.hard%' and r::text not like '%example%', r::text);
  perform pg_temp.sqlstate_of(format('select public.respond_partner(%L, true)', r ->> 'link_id'));
  r := pg_temp.pv2();
  perform pg_temp.check('D12 aceptada la invitación ya no se muestra el correo',
    r ->> 'status' = 'aceptada' and r ? 'partner_email_masked' and r -> 'partner_email_masked' = 'null'::jsonb, r::text);
end;
$$;

-- Tope: 5 invitaciones por emisor en 24 h (cuentan las que responden, incluidas las neutras).
select pg_temp.login(pg_temp.u('c3'));
do $$
declare
  i int;
  v text;
begin
  for i in 1..5 loop
    perform public.invite_partner('no.existe' || i || '@example.test');
  end loop;
  perform pg_temp.check('D13 cinco invitaciones del día pasan', true);
  v := pg_temp.sqlstate_of($q$select public.invite_partner('no.existe6@example.test')$q$);
  perform pg_temp.check('D14 la sexta invitación del mismo emisor falla con DG010', v = 'DG010', v);
  begin
    perform public.invite_partner('no.existe7@example.test');
  exception when others then
    perform pg_temp.check('D15 el mensaje del tope es reconocible', sqlerrm like '%invitaciones%', sqlerrm);
  end;
end;
$$;
select pg_temp.login(pg_temp.u('c4'));
do $$
begin
  perform pg_temp.check('D16 otro emisor no se ve afectado',
    pg_temp.sqlstate_of($q$select public.invite_partner('no.existe1@example.test')$q$) = 'ok');
end;
$$;
select pg_temp.admin();
select pg_temp.sqlstate_of($q$update public.partner_invite_log set created_at = now() - interval '25 hours' where user_id = '00000000-0000-4000-a000-0000000000c3'$q$);
select pg_temp.login(pg_temp.u('c3'));
do $$
begin
  perform pg_temp.check('D17 pasadas 24 h el cupo se renueva',
    pg_temp.sqlstate_of($q$select public.invite_partner('no.existe8@example.test')$q$) = 'ok');
  perform pg_temp.check('D18 el emisor no puede leer ni escribir el registro de invitaciones',
    pg_temp.sqlstate_of($q$select count(*) from public.partner_invite_log$q$) = '42501'
    and pg_temp.sqlstate_of($q$delete from public.partner_invite_log$q$) = '42501');
end;
$$;

-- =====================================================================================
-- F. VULN-011: al borrar la cuenta, el nombre no queda en las rutinas compartidas
-- =====================================================================================
select pg_temp.admin();
insert into public.routines (id, user_id, name, shared_from, shared_by_name, is_active)
values ('00000000-0000-4000-a000-0000000d0002', pg_temp.u('c2'), 'Rutina compartida', pg_temp.u('c1'), 'Ana Hardening', false),
       ('00000000-0000-4000-a000-0000000d0003', pg_temp.u('c2'), 'Otra compartida', pg_temp.u('c5'), 'Eli Hardening', false);
select pg_temp.login(pg_temp.u('c1'));
select public.delete_my_account();
select pg_temp.admin();
do $$
begin
  perform pg_temp.check('F1 tras borrar a Ana, la rutina compartida de Beto no contiene su nombre',
    (select shared_by_name from public.routines where id = '00000000-0000-4000-a000-0000000d0002') = 'tu pareja'
    and not exists (select 1 from public.routines where shared_by_name like '%Ana%'),
    (select shared_by_name from public.routines where id = '00000000-0000-4000-a000-0000000d0002'));
  perform pg_temp.check('F2 la rutina conserva su contenido y la compartida por otra persona no cambia',
    exists (select 1 from public.routines where id = '00000000-0000-4000-a000-0000000d0002' and name = 'Rutina compartida')
    and (select shared_by_name from public.routines where id = '00000000-0000-4000-a000-0000000d0003') = 'Eli Hardening');
  perform pg_temp.check('F3 la cuenta de Ana ya no existe', not exists (select 1 from auth.users where id = pg_temp.u('c1')));
end;
$$;

-- =====================================================================================
-- G. VULN-014: privilegios mínimos
-- =====================================================================================
select pg_temp.admin();
do $$
declare
  v_extra text;
begin
  perform pg_temp.check('G1 authenticated ya no inserta ni actualiza partner_links',
    not has_table_privilege('authenticated', 'public.partner_links', 'INSERT')
    and not has_table_privilege('authenticated', 'public.partner_links', 'UPDATE'));
  perform pg_temp.check('G2 authenticated sigue pudiendo borrar su vínculo (política vinculo_borrar)',
    has_table_privilege('authenticated', 'public.partner_links', 'DELETE'));
  perform pg_temp.check('G3 authenticated no tiene ningún privilegio sobre app_migrations',
    not has_table_privilege('authenticated', 'public.app_migrations', 'SELECT')
    and not has_table_privilege('authenticated', 'public.app_migrations', 'INSERT')
    and not has_table_privilege('authenticated', 'public.app_migrations', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.app_migrations', 'DELETE'));
  perform pg_temp.check('G4 anon no tiene privilegios sobre ninguna tabla de public',
    not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'));
  -- Cada privilegio de escritura de authenticated sobre una tabla debe tener alguna política que lo use.
  select string_agg(g.table_name || ':' || g.privilege_type, ', ' order by g.table_name) into v_extra
  from information_schema.role_table_grants g
  join information_schema.tables t on t.table_schema = g.table_schema and t.table_name = g.table_name and t.table_type = 'BASE TABLE'
  where g.table_schema = 'public' and g.grantee = 'authenticated' and g.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
    and not exists (select 1 from pg_policies p
                    where p.schemaname = 'public' and p.tablename = g.table_name
                      and (p.cmd = g.privilege_type or p.cmd = 'ALL')
                      and (p.roles && array['authenticated', 'public']::name[]));
  perform pg_temp.check('G5 todo privilegio de authenticated sobre una tabla tiene una política que lo respalda', v_extra is null, v_extra);
  perform pg_temp.check('G6 ninguna tabla de public sin RLS',
    not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity));
end;
$$;

-- =====================================================================================
-- H. Consentimiento de salud exigido por la base (DG012)
-- =====================================================================================
select pg_temp.login(pg_temp.u('c4'));
do $$
declare
  c record;
  v text;
begin
  for c in select * from (values
    ('H1', 'sleep_hours', '''menos_5'''),
    ('H2', 'pregnancy_status', '''embarazada'''),
    ('H3', 'medical_notes', '''nota'''),
    ('H4', 'has_medical_condition', 'true'),
    ('H5', 'stress_level', '''alto'''),
    ('H6', 'nutrition_phase', '''deficit''')
  ) as x(id, col, val) loop
    v := pg_temp.sqlstate_of(format($q$insert into public.health_profiles (user_id, consent_health_data, %I) values (%L, false, %s)$q$, c.col, pg_temp.u('c4'), c.val));
    perform pg_temp.check(c.id || ' INSERT sin consentimiento con ' || c.col || ' falla con DG012', v = 'DG012', v);
  end loop;
  perform pg_temp.check('H7 INSERT sin consentimiento y sin datos de salud pasa',
    pg_temp.sqlstate_of(format($q$insert into public.health_profiles (user_id, goal, consent_health_data) values (%L, 'fuerza', false)$q$, pg_temp.u('c4'))) = 'ok');
  for c in select * from (values
    ('H8', 'sleep_hours', '''menos_5'''),
    ('H9', 'pregnancy_status', '''posparto'''),
    ('H10', 'medical_notes', '''nota'''),
    ('H11', 'has_medical_condition', 'true'),
    ('H12', 'stress_level', '''medio'''),
    ('H13', 'nutrition_phase', '''superavit''')
  ) as x(id, col, val) loop
    v := pg_temp.sqlstate_of(format($q$update public.health_profiles set %I = %s where user_id = %L$q$, c.col, c.val, pg_temp.u('c4')));
    perform pg_temp.check(c.id || ' UPDATE sin consentimiento con ' || c.col || ' falla con DG012', v = 'DG012', v);
  end loop;
  perform pg_temp.check('H14 sin consentimiento no se guardan lesiones (INSERT en injury_records, DG012)',
    pg_temp.sqlstate_of($q$insert into public.injury_records (body_area, kind) values ('rodilla', 'lesion')$q$) = 'DG012');
  perform pg_temp.check('H15 UPDATE que da el consentimiento y a la vez guarda salud pasa',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set consent_health_data = true, sleep_hours = 'menos_5' where user_id = %L$q$, pg_temp.u('c4'))) = 'ok');
  perform pg_temp.check('H16 con consentimiento se guardan lesiones',
    pg_temp.sqlstate_of($q$insert into public.injury_records (body_area, kind) values ('rodilla', 'lesion')$q$) = 'ok');
  v := pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$);
  perform pg_temp.check('H17 el retiro (withdraw_health_consent) no choca con la guarda y deja todo vacío',
    v = 'ok'
    and (select sleep_hours is null and pregnancy_status = 'no' and not consent_health_data from public.health_profiles where user_id = pg_temp.u('c4'))
    and not exists (select 1 from public.injury_records where user_id = pg_temp.u('c4')),
    v || ' ' || (select to_jsonb(h)::text from public.health_profiles h where user_id = pg_temp.u('c4')));
  perform pg_temp.check('H18 el retiro es idempotente', pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = 'ok');
  perform pg_temp.check('H19 tras el retiro vuelve a regir la guarda',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set stress_level = 'alto' where user_id = %L$q$, pg_temp.u('c4'))) = 'DG012');
end;
$$;

-- save_onboarding: con consentimiento funciona (salud y lesiones); sin consentimiento y con salud, falla.
select pg_temp.login(pg_temp.u('c5'));
do $$
declare
  v text;
begin
  v := pg_temp.sqlstate_of($q$select public.save_onboarding(
      '{"experience": "principiante", "days_per_week": 3, "goal": "fuerza", "sleep_hours": "entre_7_y_8", "stress_level": "bajo",
        "pregnancy_status": "no", "has_medical_condition": true, "medical_notes": "ninguna", "consent_health_data": true,
        "consent_health_version": "2026-12-21"}'::jsonb,
      '[{"body_area": "rodilla", "kind": "lesion", "status": "activa", "year": null, "description": null}]'::jsonb)$q$);
  perform pg_temp.check('H20 save_onboarding con consentimiento, salud y lesiones funciona',
    v = 'ok'
    and (select count(*) from public.injury_records where user_id = pg_temp.u('c5')) = 1
    and (select consent_health_data and sleep_hours = 'entre_7_y_8' from public.health_profiles where user_id = pg_temp.u('c5')), v);
  perform pg_temp.check('H21 actualización parcial de save_onboarding sin la clave de consentimiento (ya consentido) funciona',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"sleep_hours": "mas_8"}'::jsonb)$q$) = 'ok');
  perform pg_temp.check('H22 save_onboarding que retira el consentimiento pero manda salud falla con DG012',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"consent_health_data": false, "stress_level": "alto"}'::jsonb)$q$) = 'DG012');
  perform pg_temp.check('H23 save_onboarding que retira el consentimiento y deja la salud vacía funciona',
    pg_temp.sqlstate_of($q$select public.save_onboarding(
      '{"consent_health_data": false, "sleep_hours": null, "stress_level": null, "nutrition_phase": null, "pregnancy_status": "no",
        "has_medical_condition": false, "medical_notes": null}'::jsonb, '[]'::jsonb)$q$) = 'ok');
end;
$$;
-- Persona nueva sin consentimiento que manda salud por save_onboarding.
select pg_temp.admin();
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000c6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fran.hard@example.test', '{}');
select pg_temp.login(pg_temp.u('c6'));
do $$
begin
  perform pg_temp.check('H24 save_onboarding sin consentimiento y con salud falla con DG012 y no deja filas',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"consent_health_data": false, "sleep_hours": "menos_5"}'::jsonb)$q$) = 'DG012'
    and not exists (select 1 from public.health_profiles where user_id = pg_temp.u('c6')));
  perform pg_temp.check('H25 save_onboarding sin consentimiento y solo con datos de entrenamiento funciona',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"consent_health_data": false, "goal": "fuerza"}'::jsonb)$q$) = 'ok');
end;
$$;
-- Datos heredados (anteriores a la guarda): una fila sin consentimiento con salud no impide cambios que no tocan salud.
select pg_temp.admin();
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-0000000000c7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gus.hard@example.test', '{}');
insert into public.health_profiles (user_id, sleep_hours, consent_health_data) values (pg_temp.u('c7'), 'menos_5', false);
select pg_temp.login(pg_temp.u('c7'));
do $$
begin
  perform pg_temp.check('H26 fila heredada (salud sin consentimiento): cambiar un campo que no es de salud sigue permitido',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set training_mode = 'avanzado' where user_id = %L$q$, pg_temp.u('c7'))) = 'ok');
  perform pg_temp.check('H27 fila heredada: cambiar el campo de salud sin consentimiento falla con DG012',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set sleep_hours = 'mas_8' where user_id = %L$q$, pg_temp.u('c7'))) = 'DG012');
  perform pg_temp.check('H28 fila heredada: vaciar el campo de salud sin consentimiento está permitido',
    pg_temp.sqlstate_of(format($q$update public.health_profiles set sleep_hours = null where user_id = %L$q$, pg_temp.u('c7'))) = 'ok');
end;
$$;

-- =====================================================================================
-- Resultado
-- =====================================================================================
select pg_temp.admin();
\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then
    raise exception E'Pruebas del endurecimiento 034 que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas del endurecimiento 034 superadas' as resultado;
rollback;
