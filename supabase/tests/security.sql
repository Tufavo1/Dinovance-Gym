-- ETAPA 0 — Pruebas de SEGURIDAD de la base, con DATOS SINTÉTICOS.
--
-- Contiene dos grupos de comprobaciones, cada una con un identificador:
--   E0-S* : defectos diagnosticados que backend va a corregir (rojo hasta que se corrijan).
--   REG-* : regresiones que deben seguir pasando antes y después de la corrección.
-- E0-S12 necesita el fixture supabase/tests/fixtures/audit_legacy.pre.sql cargado ANTES de migrar.
-- Cada comprobación anota su resultado; al final, si alguna falló, el script termina con error y
-- lista TODAS las que fallaron (no se detiene en la primera).
--
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
\set VERBOSITY terse
begin;

-- ---------- Personas sintéticas ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at)
values
  ('00000000-0000-4000-a000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.seguridad@example.test', '{"full_name": "Ana Seguridad"}', now()),
  ('00000000-0000-4000-a000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.seguridad@example.test', '{"full_name": "Beto Seguridad"}', now());
insert into public.profiles (id, full_name, phone) values
  ('00000000-0000-4000-a000-0000000000a2', 'NOMBRE-SECRETO-ANA', 'FONO-SECRETO-ANA'),
  ('00000000-0000-4000-a000-0000000000b2', 'Beto Seguridad', null)
on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a2') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b2') $$;

create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- =====================================================================================
-- 1. Privilegios de tabla de los roles de la API (E0-S1, E0-S2, E0-S3)
-- =====================================================================================
-- La protección real es RLS, pero `anon` no necesita ningún privilegio de tabla y TRUNCATE no
-- respeta RLS: un TRUNCATE concedido vacía la tabla completa de todas las personas.
do $$
declare v text;
begin
  select string_agg(format('%s:%s', table_name, privilege_type), ', ' order by table_name, privilege_type) into v
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon';
  perform pg_temp.check('E0-S1 anon sin privilegios de tabla en public', v is null, left(v, 300));

  select string_agg(table_name, ', ' order by table_name) into v
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'TRUNCATE';
  perform pg_temp.check('E0-S2 authenticated sin TRUNCATE en public', v is null, left(v, 300));

  -- Las tablas que se creen después no deben volver a recibir esos privilegios por defecto.
  -- Alcance (decisión del agente principal, ronda 2): solo los privilegios por defecto de
  -- `postgres`, el rol que ejecuta las migraciones. Los de `supabase_admin` no se pueden cambiar
  -- como postgres (N-07); su aceptación formal del riesgo queda pendiente del propietario y se
  -- compensa con E0-S3a, E0-S3b y E0-S3c.
  select string_agg(format('%s/%s:%s', coalesce(defaclnamespace::regnamespace::text, 'global'), defaclobjtype,
                           defaclacl::text), ' ; ') into v
  from pg_default_acl
  where defaclrole = 'postgres'::regrole
    and (defaclnamespace = 'public'::regnamespace or defaclnamespace = 0)
    and (defaclacl::text ~ '(^|[{,])anon='
         or (defaclobjtype = 'r' and defaclacl::text ~ 'authenticated=[a-zA-Z]*[Dxt]'));
  perform pg_temp.check('E0-S3 privilegios por defecto de postgres en public: sin anon ni TRUNCATE/REFERENCES/TRIGGER',
    v is null, left(v, 300));

  -- EXECUTE a PUBLIC en funciones nuevas de postgres: sin una entrada GLOBAL que lo quite, Postgres
  -- lo concede por defecto a PUBLIC (y por tanto a anon).
  select string_agg(defaclacl::text, ' ; ') into v
  from pg_default_acl
  where defaclrole = 'postgres'::regrole and defaclnamespace = 0 and defaclobjtype = 'f';
  perform pg_temp.check('E0-S3d funciones nuevas de postgres sin EXECUTE por defecto para PUBLIC',
    v is not null and v !~ '(^|[{,])=X',
    coalesce('entrada global: ' || v, 'sin entrada global para funciones de postgres: PUBLIC recibe EXECUTE'));
end;
$$;

-- E0-S3a: lo que de verdad importa: un objeto NUEVO creado por postgres (como en una migración).
do $$
declare v text;
begin
  create table public.zz_qa_new_table (id int);
  create sequence public.zz_qa_new_seq;
  create function public.zz_qa_new_fn() returns int language sql as 'select 1';
  select concat_ws(', ',
    case when has_table_privilege('anon', 'public.zz_qa_new_table', 'select,insert,update,delete,truncate,references,trigger')
         then 'anon con privilegios en una tabla nueva' end,
    case when has_table_privilege('authenticated', 'public.zz_qa_new_table', 'truncate,references,trigger')
         then 'authenticated con TRUNCATE/REFERENCES/TRIGGER en una tabla nueva' end,
    case when has_sequence_privilege('anon', 'public.zz_qa_new_seq', 'usage,select,update')
         then 'anon con privilegios en una secuencia nueva' end,
    case when has_function_privilege('anon', 'public.zz_qa_new_fn()', 'execute')
         then 'anon puede ejecutar una función nueva' end,
    case when exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      where p.oid = 'public.zz_qa_new_fn()'::regprocedure and a.grantee = 0)
         then 'PUBLIC puede ejecutar una función nueva' end) into v;
  perform pg_temp.check('E0-S3a objetos nuevos de postgres en public: sin privilegios para anon ni PUBLIC',
    v = '', nullif(v, ''));
  drop function public.zz_qa_new_fn();
  drop sequence public.zz_qa_new_seq;
  drop table public.zz_qa_new_table;
end;
$$;

-- E0-S3b / E0-S3c: controles compensatorios (deben seguir en verde).
do $$
declare v text;
begin
  -- Todo objeto de public pertenece a postgres: así solo aplican los privilegios por defecto de
  -- postgres, no los de supabase_admin. Hoy no hay excepciones que justificar.
  select string_agg(format('%s %s (%s)', kind, name, owner), ', ') into v from (
    select 'relación' as kind, c.relname as name, pg_get_userbyid(c.relowner) as owner
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relowner <> 'postgres'::regrole
    union all
    select 'función', p.proname, pg_get_userbyid(p.proowner)
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proowner <> 'postgres'::regrole
    union all
    select 'tipo', t.typname, pg_get_userbyid(t.typowner)
    from pg_type t where t.typnamespace = 'public'::regnamespace and t.typowner <> 'postgres'::regrole
  ) x;
  perform pg_temp.check('E0-S3b todos los objetos de public pertenecen a postgres', v is null, left(v, 300));

  select string_agg(p.proname, ', ') into v
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
    -- Migración 032: las únicas funciones abiertas al invitado son estas cinco, de solo lectura (guest_access.sql).
    and p.proname <> all (array['guest_area_muscles', 'guest_catalog_contraindications', 'guest_catalog_exercises', 'guest_get_publication', 'guest_list_publications']);
  perform pg_temp.check('E0-S3c ninguna función de public ejecutable por anon (salvo las 5 de lectura del invitado)', v is null, v);

  select string_agg(distinct c.relname, ', ') into v
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S', 'p')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
         or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'usage,select,update')));
  perform pg_temp.check('E0-S3e anon sin ningún permiso sobre tablas, vistas ni secuencias de public', v is null, left(v, 300));
end;
$$;

-- E0-S10 (N-08): authenticated solo LEE catálogos; nadie escribe el historial ni el registro de
-- migraciones por la API (el historial lo escribe solo el disparador, SECURITY DEFINER).
do $$
declare v text;
begin
  select string_agg(format('%s:%s', g.table_name, g.privilege_type), ', ' order by g.table_name, g.privilege_type) into v
  from information_schema.role_table_grants g
  where g.table_schema = 'public' and g.grantee = 'authenticated'
    and g.privilege_type in ('INSERT', 'UPDATE', 'DELETE')
    and (g.table_name in ('audit_log', 'app_migrations')
         or g.table_name in (select tablename from pg_policies where schemaname = 'public' and policyname = 'catalogo_lectura'));
  perform pg_temp.check('E0-S10 authenticated sin INSERT/UPDATE/DELETE en catálogos, audit_log y app_migrations',
    v is null, left(v, 400));
end;
$$;

-- TRUNCATE real como anon (antes de sembrar datos de Ana, sobre una tabla con filas del catálogo).
do $$
declare v_before bigint; v_after bigint; v_err text;
begin
  select count(*) into v_before from public.area_muscles;
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  begin
    truncate public.area_muscles cascade;
  exception when insufficient_privilege then v_err := 'denegado';
  end;
  perform set_config('role', 'postgres', true);
  select count(*) into v_after from public.area_muscles;
  perform pg_temp.check('E0-S1b anon no puede vaciar una tabla con TRUNCATE', v_after = v_before,
    format('filas antes %s, después %s (%s)', v_before, v_after, coalesce(v_err, 'TRUNCATE aceptado')));
end;
$$;
reset role;

-- =====================================================================================
-- 2. Ana registra datos de salud y personales y los corrige (deja historial)
-- =====================================================================================
select pg_temp.ana();
insert into public.health_profiles (user_id, has_medical_condition, medical_notes, pregnancy_status, consent_health_data)
  values ('00000000-0000-4000-a000-0000000000a2', true, 'SALUD-SECRETA-ANA-1', 'embarazada', true);
insert into public.injury_records (body_area, kind, description) values ('rodilla', 'lesion', 'LESION-SECRETA-ANA');
insert into public.body_metrics (measured_on, weight_kg) values (current_date, 71.3);
insert into public.body_measurements (measured_on, kind, value) values (current_date, 'cintura', 83.9);

update public.health_profiles set medical_notes = 'SALUD-SECRETA-ANA-2' where user_id = '00000000-0000-4000-a000-0000000000a2';
update public.body_metrics set weight_kg = 72.6;
update public.body_measurements set value = 84.7;
update public.profiles set phone = 'FONO-SECRETO-ANA-2' where id = '00000000-0000-4000-a000-0000000000a2';
reset role;

-- E0-S4: una corrección de datos de salud no deja en audit_log el contenido sensible completo.
do $$
declare v text;
begin
  select string_agg(distinct table_name, ', ') into v
  from public.audit_log
  where table_name in ('health_profiles', 'body_metrics', 'body_measurements')
    and (old_data::text ~ 'SALUD-SECRETA|embarazada|71\.3|72\.6|83\.9|84\.7'
         or coalesce(new_data::text, '') ~ 'SALUD-SECRETA|embarazada|71\.3|72\.6|83\.9|84\.7');
  perform pg_temp.check('E0-S4 audit_log no copia el contenido de salud al corregirlo', v is null,
    'tablas con contenido sensible en el historial: ' || coalesce(v, '-'));
end;
$$;

-- REG-A1: el historial sigue sirviendo para lo que se creó (corregir un entrenamiento conserva el valor).
select pg_temp.ana();
do $$
declare v_id uuid; r record;
begin
  v_id := public.log_workout(jsonb_build_object(
    'client_id', '22222222-2222-4222-8222-222222222222',
    'started_at', now() - interval '1 hour', 'finished_at', now(),
    'sets', jsonb_build_array(jsonb_build_object('exercise_id', 'Leg_Press', 'set_number', 1, 'reps', 10, 'load_value', 80, 'load_unit', 'kg'))));
  update public.set_logs set reps = 9 where workout_id = v_id;
  select * into r from public.audit_log where table_name = 'set_logs' order by id desc limit 1;
  perform pg_temp.check('REG-A1 corregir una serie conserva el valor original en el historial',
    r.action = 'UPDATE' and (r.old_data ->> 'reps')::int = 10 and r.owner_id = '00000000-0000-4000-a000-0000000000a2');
  perform pg_temp.check('REG-A2 la dueña ve su historial; nadie más',
    (select count(*) from public.audit_log) >= 1);
end;
$$;
select pg_temp.beto();
select pg_temp.check('REG-A2b Beto no ve el historial de Ana', (select count(*) from public.audit_log) = 0);
reset role;

-- =====================================================================================
-- 2b. Entrenamientos, series y metas corporales en el historial (E0-S11, N-01)
-- =====================================================================================
-- Regla del propietario: no se conservan copias completas de información sensible. En el
-- historial se puede conservar la carga, las repeticiones o las fechas, pero no:
--   set_logs:      bodyweight_kg, note
--   workout_logs:  readiness, fatigue, discomfort_areas, discomfort_note, notes
--   fitness_goals: start_value y target_value de las metas de tipo peso_corporal o medida
-- Una clave "sensible" solo se acepta ausente o con valor null (p. ej. una lista de columnas
-- cambiadas, sin valores).
create function pg_temp.sensitive_in_audit(p_where text default 'true') returns text language plpgsql as $$
declare v text;
begin
  execute format($q$
    select string_agg(distinct format('%%s.%%s', a.table_name, k.key), ', ')
    from public.audit_log a
    cross join lateral (
      select key from jsonb_each(case when jsonb_typeof(a.old_data) = 'object' then a.old_data else '{}' end)
      where jsonb_typeof(value) <> 'null'
      union
      select key from jsonb_each(case when jsonb_typeof(a.new_data) = 'object' then a.new_data else '{}' end)
      where jsonb_typeof(value) <> 'null'
    ) k
    where (%s)
      and (
        (a.table_name = 'set_logs' and k.key in ('bodyweight_kg', 'note'))
        or (a.table_name = 'workout_logs' and k.key in ('readiness', 'fatigue', 'discomfort_areas', 'discomfort_note', 'notes'))
        or (a.table_name = 'fitness_goals' and k.key in ('start_value', 'target_value')
            and coalesce(a.old_data ->> 'kind', a.new_data ->> 'kind') in ('peso_corporal', 'medida'))
      )$q$, p_where) into v;
  return v;
end;
$$;

select pg_temp.ana();
do $$
declare
  v_workout uuid;
  v_goal_w uuid;
  v_goal_m uuid;
begin
  -- INSERT (no audita) y después UPDATE y DELETE (sí auditan).
  v_workout := public.log_workout(jsonb_build_object(
    'client_id', '66666666-6666-4666-8666-666666666666',
    'started_at', now() - interval '5 hours', 'finished_at', now() - interval '4 hours',
    'readiness', 2, 'fatigue', 4, 'discomfort_areas', jsonb_build_array('rodilla'),
    'discomfort_note', 'MOLESTIA-SECRETA-ANA', 'notes', 'NOTAS-SECRETAS-ANA',
    'sets', jsonb_build_array(jsonb_build_object(
      'exercise_id', 'Pullups', 'set_number', 1, 'reps', 6, 'load_value', 0, 'load_unit', 'kg',
      'load_kind', 'corporal', 'bodyweight_kg', 70.71, 'note', 'NOTA-SERIE-SECRETA-ANA'))));
  update public.set_logs set bodyweight_kg = 70.93, note = 'NOTA-SERIE-SECRETA-ANA-2', reps = 7 where workout_id = v_workout;
  update public.workout_logs set readiness = 3, fatigue = 5, discomfort_note = 'MOLESTIA-SECRETA-ANA-2',
    notes = 'NOTAS-SECRETAS-ANA-2', discomfort_areas = array['rodilla', 'hombro'] where id = v_workout;

  insert into public.fitness_goals (kind, title, start_value, target_value, unit)
    values ('peso_corporal', 'Meta de peso', 70.71, 65.37, 'kg') returning id into v_goal_w;
  insert into public.fitness_goals (kind, measure_kind, title, start_value, target_value, unit)
    values ('medida', 'cintura', 'Meta de cintura', 88.43, 81.19, 'cm') returning id into v_goal_m;
  update public.fitness_goals set target_value = target_value - 0.5 where id in (v_goal_w, v_goal_m);
  delete from public.fitness_goals where id = v_goal_m;

  -- Borrar el entrenamiento: las series caen en cascada y también se auditan.
  delete from public.workout_logs where id = v_workout;
end;
$$;
reset role;

do $$
declare v text;
begin
  v := pg_temp.sensitive_in_audit($w$a.owner_id = '00000000-0000-4000-a000-0000000000a2'$w$);
  perform pg_temp.check('E0-S11 audit_log no copia peso corporal, notas, molestias ni metas corporales (N-01)',
    v is null, 'claves sensibles con valor en el historial: ' || coalesce(v, '-'));

  select string_agg(distinct table_name, ', ') into v from public.audit_log
  where old_data::text ~ 'SECRETA-ANA|70\.71|70\.93|65\.37|88\.43|81\.19|64\.87|80\.69'
     or coalesce(new_data::text, '') ~ 'SECRETA-ANA|70\.71|70\.93|65\.37|88\.43|81\.19|64\.87|80\.69';
  perform pg_temp.check('E0-S11b ningún valor sensible de esas tablas aparece en el historial (búsqueda literal)',
    v is null, 'tablas: ' || coalesce(v, '-'));

  -- El historial sigue sirviendo para corregir errores de registro (REG-A1 sigue valiendo).
  perform pg_temp.check('REG-A3 el historial del entrenamiento conserva lo no sensible (reps de la serie)',
    exists (select 1 from public.audit_log
            where owner_id = '00000000-0000-4000-a000-0000000000a2' and table_name = 'set_logs'
              and (old_data ->> 'reps')::int = 6));
end;
$$;

-- E0-S12 (N-01 y N-02): filas del historial escritas ANTES de la migración (fixture
-- supabase/tests/fixtures/audit_legacy.pre.sql, que test-db.sh debe cargar antes de migrar).
do $$
declare
  v_oid oid;
  v_rows bigint;
  v text;
begin
  if to_regclass('qa.fixtures') is null then
    perform pg_temp.check('E0-S12 historial anterior a la migración anonimizado (también filas sin dueño)', false,
      'fixture no cargado: test-db.sh debe ejecutar supabase/tests/fixtures/*.pre.sql antes de migrar');
    return;
  end if;
  select audit_log_oid into v_oid from qa.fixtures where name = 'audit_legacy';
  if v_oid is distinct from to_regclass('public.audit_log')::oid then
    -- La reversa de la 018 borró y recreó audit_log: las filas antiguas ya no existen.
    perform pg_temp.check('E0-S12 historial anterior a la migración anonimizado (también filas sin dueño)', true,
      'no aplica: audit_log se recreó tras la reversa');
    return;
  end if;
  select count(*) into v_rows from public.audit_log where row_id like 'qa-legacy-%';
  v := pg_temp.sensitive_in_audit($w$a.row_id like 'qa-legacy-%'$w$);
  if v is null then
    select string_agg(distinct table_name, ', ') into v from public.audit_log
    where row_id like 'qa-legacy-%'
      and (old_data::text ~ 'LEGAD|66\.6|61\.17|60\.93|91\.37|84\.29|embarazada'
           or coalesce(new_data::text, '') ~ 'LEGAD|66\.6|61\.17|60\.93|91\.37|84\.29|embarazada');
  end if;
  perform pg_temp.check('E0-S12 historial anterior a la migración anonimizado (también filas sin dueño)', v is null,
    format('%s filas antiguas; con datos sensibles: %s', v_rows, coalesce(v, '-')));
end;
$$;

-- =====================================================================================
-- 3. log_workout: idempotencia (REG-L1) y colisión simultánea (E0-S5)
-- =====================================================================================
select pg_temp.ana();
do $$
declare
  v_payload jsonb := jsonb_build_object(
    'client_id', '33333333-3333-4333-8333-333333333333',
    'started_at', now() - interval '2 hours', 'finished_at', now() - interval '1 hour',
    'sets', jsonb_build_array(jsonb_build_object('exercise_id', 'Leg_Press', 'set_number', 1, 'reps', 8, 'load_value', 90, 'load_unit', 'kg')));
  v_first uuid;
  v_again uuid;
begin
  v_first := public.log_workout(v_payload);
  v_again := public.log_workout(v_payload);
  perform pg_temp.check('REG-L1 reenviar el mismo client_id devuelve el mismo id sin duplicar',
    v_first = v_again
    and (select count(*) from public.workout_logs where client_id = '33333333-3333-4333-8333-333333333333') = 1
    and (select count(*) from public.set_logs where workout_id = v_first) = 1);
end;
$$;
reset role;

-- Colisión determinista: un disparador temporal inserta el MISMO client_id justo antes de que
-- log_workout inserte el suyo, como haría un segundo envío simultáneo que ganó la carrera después
-- de la comprobación previa de log_workout. Lo correcto es devolver el id del que ganó.
create function public.zz_qa_simulate_race() returns trigger language plpgsql as $$
begin
  if new.client_id = '44444444-4444-4444-8444-444444444444' and current_setting('qa.race', true) is distinct from 'done' then
    perform set_config('qa.race', 'done', true);
    insert into public.workout_logs (id, user_id, client_id, started_at, finished_at)
      values ('55555555-5555-4555-8555-555555555555', new.user_id, new.client_id, new.started_at, new.finished_at);
  end if;
  return new;
end;
$$;
create trigger zz_qa_simulate_race before insert on public.workout_logs
  for each row execute function public.zz_qa_simulate_race();
grant execute on function public.zz_qa_simulate_race() to authenticated;

select pg_temp.ana();
do $$
declare v_id uuid; v_err text;
begin
  begin
    v_id := public.log_workout(jsonb_build_object(
      'client_id', '44444444-4444-4444-8444-444444444444',
      'started_at', now() - interval '3 hours', 'finished_at', now() - interval '2 hours', 'sets', '[]'::jsonb));
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  perform pg_temp.check('E0-S5 envío simultáneo con el mismo client_id: devuelve el id existente, sin 23505',
    v_err is null and v_id = '55555555-5555-4555-8555-555555555555'
    and (select count(*) from public.workout_logs where client_id = '44444444-4444-4444-8444-444444444444') = 1,
    coalesce(v_err, 'id devuelto ' || coalesce(v_id::text, 'null')));
end;
$$;
reset role;
drop trigger zz_qa_simulate_race on public.workout_logs;
drop function public.zz_qa_simulate_race();

-- =====================================================================================
-- 4. Pareja: enumeración de correos (E0-S6) y datos antes del consentimiento (E0-S7)
-- =====================================================================================
select pg_temp.beto();
do $$
declare
  v_missing text;
  v_existing text;
  r record;
begin
  -- Primero el correo que no existe (así no interfiere el vínculo que crea el segundo).
  begin
    perform public.invite_partner('nadie.existe@example.test');
    v_missing := 'ok';
  exception when others then v_missing := sqlstate || ': ' || sqlerrm;
  end;
  begin
    perform public.invite_partner('ana.seguridad@example.test');
    v_existing := 'ok';
  exception when others then v_existing := sqlstate || ': ' || sqlerrm;
  end;
  perform pg_temp.check('E0-S6 invite_partner responde igual exista o no el correo', v_missing = v_existing,
    format('no existe -> %s | existe -> %s', v_missing, v_existing));

  -- Beto invitó a Ana; Ana todavía no aceptó.
  select * into r from public.my_partner();
  perform pg_temp.check('E0-S7 con la invitación pendiente, quien invita no ve el nombre ni el id de la otra persona',
    r.status = 'pendiente' and r.partner_user_id is null
    and coalesce(r.partner_name, '') not like '%SECRETO-ANA%',
    format('estado %s, nombre %s, id %s', r.status, r.partner_name, r.partner_user_id));
  perform pg_temp.check('REG-P1 sin aceptar, no hay resumen de la otra persona',
    (public.partner_weekly_summary(8) ->> 'available')::boolean = false);
end;
$$;

-- E0-S9 (N-03b): tampoco por la tabla. Una lectura directa de partner_links (lo que permite la API
-- REST) no revela a quien invita el id de la otra persona mientras no acepte.
do $$
declare
  v_seen bigint := 0;
  v_how text := 'lectura permitida';
begin
  begin
    select count(*) into v_seen from public.partner_links
    where partner_id = '00000000-0000-4000-a000-0000000000a2' or requester_id = '00000000-0000-4000-a000-0000000000a2';
  exception when insufficient_privilege then v_how := 'lectura de la columna denegada';
  end;
  perform pg_temp.check('E0-S9 con la invitación pendiente, quien invita no lee partner_id por tabla (N-03b)', v_seen = 0,
    format('%s; filas que revelan a Ana: %s', v_how, v_seen));
end;
$$;

-- Quien RECIBE la invitación sí sabe quién la envió (lo exige integration.sql).
select pg_temp.ana();
select pg_temp.check('REG-P2 quien recibe la invitación ve el nombre de quien invita',
  (select status = 'pendiente' and partner_name = 'Beto Seguridad' and not i_invited from public.my_partner()));

-- Quien invita puede cancelar la invitación pendiente. Hoy la app usa DELETE directo sobre
-- partner_links por link_id (partner.service.ts). Si backend define otra vía (RPC), esta
-- comprobación debe usar esa vía: el contrato es "cancelar sigue funcionando".
select pg_temp.beto();
do $$
declare v_link uuid; v_deleted bigint := 0; v_err text;
begin
  select link_id into v_link from public.my_partner();
  begin
    delete from public.partner_links where id = v_link;
    get diagnostics v_deleted = row_count;
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  perform pg_temp.check('REG-P3 quien invita puede cancelar la invitación pendiente',
    v_link is not null and v_deleted = 1 and not exists (select 1 from public.my_partner()),
    format('link %s, borradas %s %s', v_link, v_deleted, coalesce(v_err, '')));
end;
$$;
reset role;
select pg_temp.check('REG-P3b la invitación cancelada ya no existe',
  not exists (select 1 from public.partner_links where requester_id = '00000000-0000-4000-a000-0000000000b2'));

-- =====================================================================================
-- 5. Borrado de la cuenta de Ana (E0-S8)
-- =====================================================================================
-- Hoy no hay función de "borrar mi cuenta": se simula como lo haría Supabase Auth, borrando el
-- usuario (las tablas personales caen en cascada y el disparador de auditoría anota cada DELETE).
delete from auth.users where id = '00000000-0000-4000-a000-0000000000a2';
do $$
declare v_rows bigint; v_tables text;
begin
  perform pg_temp.check('REG-D1 el borrado de la cuenta elimina sus datos personales',
    not exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a2')
    and not exists (select 1 from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a2')
    and not exists (select 1 from public.body_metrics where user_id = '00000000-0000-4000-a000-0000000000a2')
    and not exists (select 1 from public.profiles where id = '00000000-0000-4000-a000-0000000000a2'));

  select count(*), string_agg(distinct table_name, ', ') into v_rows, v_tables
  from public.audit_log
  where owner_id = '00000000-0000-4000-a000-0000000000a2'
     or changed_by = '00000000-0000-4000-a000-0000000000a2'
     or old_data::text ~ 'SECRETO|SECRETA|00000000-0000-4000-a000-0000000000a2'
     or coalesce(new_data::text, '') ~ 'SECRETO|SECRETA|00000000-0000-4000-a000-0000000000a2';
  perform pg_temp.check('E0-S8 tras borrar la cuenta no queda en audit_log ningún dato de esa persona', v_rows = 0,
    format('%s filas en audit_log (tablas: %s)', v_rows, coalesce(v_tables, '-')));
end;
$$;

-- =====================================================================================
-- Resultado
-- =====================================================================================
\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then
    raise exception E'Pruebas de seguridad que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas de seguridad superadas' as resultado;
rollback;
