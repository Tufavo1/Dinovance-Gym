-- Pruebas de la migración 033 (consentimiento de salud demostrable y revocable, aceptación versionada de la política de
-- privacidad), con DATOS SINTÉTICOS. Todo corre en una transacción que termina en ROLLBACK. Verifica:
--   A*: accept_privacy_policy (solo authenticated, solo la propia fila, fecha del servidor, versión validada, idempotente).
--   P*: permisos: anon no ejecuta ninguna RPC nueva ni lee la tabla; nadie escribe consent_records directamente.
--   H*: consentimiento de salud: la versión y la fecha las fija el servidor (disparadores), aunque el cliente envíe otra.
--   W*: withdraw_health_consent borra EXACTAMENTE los datos de salud (no la cuenta, rutinas, entrenamientos ni medidas),
--       deja constancia (consent_records + audit_log sin datos de salud), es idempotente y no toca a otra persona.
--   E*: export_my_data incluye el historial de consentimientos y las columnas nuevas.
\set VERBOSITY terse
begin;

-- Simula una migración futura que publica una segunda versión de la política (la lista es cerrada: solo las publicadas
-- son válidas). Se deshace con el ROLLBACK final.
create or replace function public._published_policy_versions()
returns text[] language sql immutable set search_path = '' as $$ select array['2026-12-21', '2027-03-01']::text[] $$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.consent@example.test', '{"full_name": "Ana Consent"}'),
  ('00000000-0000-4000-a000-0000000000b8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.consent@example.test', '{"full_name": "Beto Consent"}');

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a8') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b8') $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
-- Autenticado pero sin "sub": auth.uid() es null.
create function pg_temp.no_session() returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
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
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Datos sintéticos de Ana (con salud) y de Beto (con salud, no debe cambiar nunca).
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, review_status)
values ('cons-ok', 'Consent Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'verificado');

select pg_temp.admin();
insert into public.routines (id, user_id, name) values
  ('00000000-0000-4000-a000-0000000d0001', '00000000-0000-4000-a000-0000000000a8', 'Rutina de Ana'),
  ('00000000-0000-4000-a000-0000000d0002', '00000000-0000-4000-a000-0000000000b8', 'Rutina de Beto');
insert into public.body_metrics (user_id, weight_kg) values
  ('00000000-0000-4000-a000-0000000000a8', 60), ('00000000-0000-4000-a000-0000000000b8', 80);
insert into public.body_measurements (user_id, kind, value) values
  ('00000000-0000-4000-a000-0000000000a8', 'cintura', 70), ('00000000-0000-4000-a000-0000000000b8', 'cintura', 90);

-- =====================================================================================
-- P. Permisos
-- =====================================================================================
select pg_temp.as_anon();
do $$
begin
  perform pg_temp.check('P1 anon no ejecuta accept_privacy_policy',
    pg_temp.sqlstate_of($q$select public.accept_privacy_policy('2026-12-21')$q$) = '42501');
  perform pg_temp.check('P2 anon no ejecuta withdraw_health_consent',
    pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = '42501');
  perform pg_temp.check('P3 anon no ejecuta my_consent_status',
    pg_temp.sqlstate_of($q$select public.my_consent_status()$q$) = '42501');
  perform pg_temp.check('P4 anon no lee consent_records',
    pg_temp.sqlstate_of($q$select count(*) from public.consent_records$q$) = '42501');
  perform pg_temp.check('P4b anon no escribe consent_records',
    pg_temp.sqlstate_of($q$insert into public.consent_records (user_id, kind, action, version)
      values ('00000000-0000-4000-a000-0000000000a8', 'privacy_policy', 'accept', '2026-12-21')$q$) = '42501');
end;
$$;

select pg_temp.no_session();
do $$
begin
  perform pg_temp.check('P5 sin sesión (auth.uid() nulo) accept falla con 42501',
    pg_temp.sqlstate_of($q$select public.accept_privacy_policy('2026-12-21')$q$) = '42501');
  perform pg_temp.check('P6 sin sesión withdraw falla con 42501',
    pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = '42501');
  perform pg_temp.check('P7 sin sesión my_consent_status falla con 42501',
    pg_temp.sqlstate_of($q$select public.my_consent_status()$q$) = '42501');
end;
$$;

-- =====================================================================================
-- A. Aceptación de la política
-- =====================================================================================
select pg_temp.ana();
do $$
declare
  v_at timestamptz; v_at2 timestamptz; v_st jsonb; v_n integer; v text;
begin
  v_at := public.accept_privacy_policy('2026-12-21');
  select count(*) into v_n from public.consent_records where kind = 'privacy_policy';
  perform pg_temp.check('A1 aceptar crea un registro con la versión y la fecha del servidor',
    v_n = 1 and v_at = now()
    and exists (select 1 from public.consent_records c where c.kind = 'privacy_policy' and c.action = 'accept'
                and c.version = '2026-12-21' and c.recorded_at = now()
                and c.user_id = '00000000-0000-4000-a000-0000000000a8'), v_n::text);
  v_at2 := public.accept_privacy_policy('2026-12-21');
  select count(*) into v_n from public.consent_records where kind = 'privacy_policy';
  perform pg_temp.check('A2 aceptar la misma versión es idempotente (no duplica) y devuelve la fecha original',
    v_n = 1 and v_at2 = v_at, v_n::text);
  v_st := public.my_consent_status();
  perform pg_temp.check('A3 el estado muestra la versión aceptada y su fecha',
    v_st ->> 'policy_version' = '2026-12-21' and (v_st ->> 'policy_accepted_at')::timestamptz = v_at
    and (v_st ->> 'health_consent')::boolean = false, v_st::text);

  foreach v in array array['', 'x', '2026-13-45', '2026-02-30', '2026-12-2', '20261221', '2026-12-21 ', ' 2026-12-21',
                           '2026/12/21', '2026-12-21T00:00', '0000-01-01', '1999-01-01', repeat('9', 300)]
  loop
    perform pg_temp.check('A4 versión inválida rechazada: ' || left(v, 20),
      pg_temp.sqlstate_of(format('select public.accept_privacy_policy(%L)', v)) = '22023',
      pg_temp.sqlstate_of(format('select public.accept_privacy_policy(%L)', v)));
  end loop;
  perform pg_temp.check('A5 versión nula rechazada',
    pg_temp.sqlstate_of($q$select public.accept_privacy_policy(null)$q$) = '22023');

  -- Una versión nueva agrega un registro y pasa a ser la vigente.
  perform public.accept_privacy_policy('2027-03-01');
  select count(*) into v_n from public.consent_records where kind = 'privacy_policy';
  v_st := public.my_consent_status();
  perform pg_temp.check('A6 una versión nueva agrega registro y es la vigente',
    v_n = 2 and v_st ->> 'policy_version' = '2027-03-01', v_st::text);
end;
$$;

-- Beto no ve lo de Ana y nadie escribe la tabla directamente.
select pg_temp.beto();
do $$
declare v_st jsonb;
begin
  perform pg_temp.check('A7 Beto no ve los registros de Ana', (select count(*) from public.consent_records) = 0);
  v_st := public.my_consent_status();
  perform pg_temp.check('A8 el estado de Beto está vacío', v_st ->> 'policy_version' is null, v_st::text);
  perform pg_temp.check('A9 no se escribe consent_records directamente (INSERT)',
    pg_temp.sqlstate_of($q$insert into public.consent_records (user_id, kind, action, version)
      values ('00000000-0000-4000-a000-0000000000b8', 'privacy_policy', 'accept', '2026-12-21')$q$) = '42501');
  perform pg_temp.check('A10 no se modifica consent_records (UPDATE)',
    pg_temp.sqlstate_of($q$update public.consent_records set version = '2026-01-01'$q$) = '42501');
  perform pg_temp.check('A11 no se borra consent_records (DELETE)',
    pg_temp.sqlstate_of($q$delete from public.consent_records$q$) = '42501');
end;
$$;

-- =====================================================================================
-- H. Consentimiento de salud: versión y fecha del servidor
-- =====================================================================================
select pg_temp.ana();
do $$
declare
  v_area text := (select code from public.body_areas order by code limit 1);
  v_area2 text := (select code from public.body_areas order by code offset 1 limit 1);
  v_st jsonb; v_n integer;
begin
  -- El cliente intenta fijar su propia fecha de consentimiento: el servidor la ignora.
  perform public.save_onboarding(
    jsonb_build_object('experience', 'principiante', 'goal', 'salud_general', 'last_trained', 'actualmente',
      'training_styles', jsonb_build_array('musculacion'), 'pregnancy_status', 'embarazada',
      'has_medical_condition', true, 'medical_notes', 'SENTINELA-NOTA-MEDICA',
      'sleep_hours', 'entre_5_y_6', 'stress_level', 'alto', 'nutrition_phase', 'deficit',
      'consent_health_data', true, 'consent_health_version', '2026-12-21', 'consent_at', '2000-01-01T00:00:00Z'),
    jsonb_build_array(
      jsonb_build_object('body_area', v_area, 'kind', 'lesion', 'status', 'activa', 'year', 2024, 'description', 'SENTINELA-LESION'),
      jsonb_build_object('body_area', v_area2, 'kind', 'condicion', 'status', 'activa', 'year', null, 'description', null)));
  perform pg_temp.check('H1 la fecha de consentimiento la pone el servidor (now()), no el cliente',
    (select h.consent_at = now() and h.consent_health_version = '2026-12-21' and h.consent_health_data
       from public.health_profiles h where h.user_id = '00000000-0000-4000-a000-0000000000a8'));
  update public.health_profiles set consent_at = '2001-01-01T00:00:00Z';
  perform pg_temp.check('H2 un UPDATE directo de consent_at no cambia la fecha',
    (select h.consent_at = now() from public.health_profiles h));
  perform pg_temp.check('H3 el consentimiento queda registrado con su versión',
    exists (select 1 from public.consent_records c where c.kind = 'health_data' and c.action = 'accept' and c.version = '2026-12-21'));
  -- Guardar de nuevo el cuestionario con el mismo consentimiento no duplica registros.
  perform public.save_onboarding(jsonb_build_object('goal', 'fuerza', 'consent_health_data', true, 'consent_health_version', '2026-12-21'));
  select count(*) into v_n from public.consent_records where kind = 'health_data';
  perform pg_temp.check('H4 guardar de nuevo con el mismo consentimiento no duplica registros', v_n = 1, v_n::text);
  perform pg_temp.check('H5 versión de consentimiento inválida rechazada (22023)',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"consent_health_data": true, "consent_health_version": "ayer"}'::jsonb)$q$) = '22023');
  perform pg_temp.check('H6 un cliente anterior (sin versión) sigue funcionando',
    pg_temp.sqlstate_of($q$select public.save_onboarding('{"goal": "fuerza", "consent_health_data": true}'::jsonb)$q$) = 'ok');
  perform pg_temp.check('H6b ese guardado sin versión no pierde la versión ni la fecha',
    (select h.consent_health_version = '2026-12-21' and h.consent_at = now() from public.health_profiles h
      where h.user_id = '00000000-0000-4000-a000-0000000000a8'));
  v_st := public.my_consent_status();
  perform pg_temp.check('H7 el estado refleja el consentimiento de salud',
    (v_st ->> 'health_consent')::boolean and v_st ->> 'health_consent_version' = '2026-12-21'
    and v_st ->> 'health_consent_at' is not null and v_st ->> 'health_withdrawn_at' is null, v_st::text);
end;
$$;

-- Beto: mismo conjunto de datos de salud, que NO debe cambiar con lo que haga Ana.
select pg_temp.beto();
do $$
declare v_area text := (select code from public.body_areas order by code limit 1);
begin
  perform public.save_onboarding(
    jsonb_build_object('experience', 'avanzado', 'goal', 'fuerza', 'pregnancy_status', 'no', 'has_medical_condition', true,
      'medical_notes', 'NOTA-DE-BETO', 'sleep_hours', 'entre_7_y_8', 'stress_level', 'bajo', 'nutrition_phase', 'mantenimiento',
      'consent_health_data', true, 'consent_health_version', '2026-12-21'),
    jsonb_build_array(jsonb_build_object('body_area', v_area, 'kind', 'cirugia', 'status', 'recuperada', 'year', 2020, 'description', 'LESION-DE-BETO')));
end;
$$;

-- Datos que dependen del consentimiento o contienen salud: entrenamientos con molestias, autorizaciones, publicaciones.
select pg_temp.admin();
insert into public.workout_logs (id, user_id, discomfort_areas, discomfort_note, readiness, fatigue, notes) values
  ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000000a8', array['rodilla'], 'SENTINELA-MOLESTIA', 3, 2, 'nota libre de Ana'),
  ('00000000-0000-4000-a000-0000000e0002', '00000000-0000-4000-a000-0000000000a8', '{}', null, 4, 1, null),
  ('00000000-0000-4000-a000-0000000e0003', '00000000-0000-4000-a000-0000000000b8', array['hombro'], 'MOLESTIA-DE-BETO', 3, 3, null);
insert into public.exercise_clearances (user_id, exercise_id, note) values
  ('00000000-0000-4000-a000-0000000000a8', 'cons-ok', 'SENTINELA-AUTORIZACION'),
  ('00000000-0000-4000-a000-0000000000b8', 'cons-ok', 'AUTORIZACION-DE-BETO');
insert into public.routine_publications (id, owner_id, alias, name, description, payload, creator_snapshot) values
  ('00000000-0000-4000-a000-0000000c0a01', '00000000-0000-4000-a000-0000000000a8', 'Ana', 'Pub de Ana', 'd', '{"days":[]}',
   '{"edad":"30-34","nivel":"principiante","embarazo":"embarazada","lesiones":[{"zona":"x"}],"condiciones":{"medica":true}}'),
  ('00000000-0000-4000-a000-0000000c0b01', '00000000-0000-4000-a000-0000000000b8', 'Beto', 'Pub de Beto', 'd', '{"days":[]}',
   '{"nivel":"avanzado","embarazo":"no","lesiones":[{"zona":"y"}]}');

-- =====================================================================================
-- W. Retiro del consentimiento
-- =====================================================================================
select pg_temp.ana();
do $$
declare
  v_at timestamptz; v_h public.health_profiles; v_st jsonb; v_n integer; v_audit text; v_w1 integer; v_w2 integer; v_rec integer;
begin
  v_at := public.withdraw_health_consent();
  perform pg_temp.check('W1 el retiro devuelve la fecha del servidor', v_at = now(), v_at::text);

  select count(*) into v_n from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a8';
  perform pg_temp.check('W2 se borran las lesiones, cirugías y condiciones', v_n = 0, v_n::text);
  select count(*) into v_n from public.exercise_clearances where user_id = '00000000-0000-4000-a000-0000000000a8';
  perform pg_temp.check('W3 se borran las autorizaciones de ejercicios (su nota puede tener salud)', v_n = 0, v_n::text);

  select * into v_h from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a8';
  perform pg_temp.check('W4 el perfil de salud queda con el consentimiento en falso y sin fecha ni versión',
    v_h.user_id is not null and not v_h.consent_health_data and v_h.consent_at is null and v_h.consent_health_version is null);
  perform pg_temp.check('W5 se borran embarazo, condición médica y notas médicas',
    v_h.pregnancy_status = 'no' and not v_h.has_medical_condition and v_h.medical_notes is null);
  perform pg_temp.check('W5b se borran sueño, estrés y fase nutricional',
    v_h.sleep_hours is null and v_h.stress_level is null and v_h.nutrition_phase is null);
  perform pg_temp.check('W5c NO se borran los datos de entrenamiento del cuestionario',
    v_h.experience = 'principiante' and v_h.goal = 'fuerza' and (v_h.training_styles = array['musculacion']));

  perform pg_temp.check('W6 se borran las molestias de los entrenamientos pero los entrenamientos siguen',
    (select count(*) from public.workout_logs where user_id = '00000000-0000-4000-a000-0000000000a8') = 2
    and not exists (select 1 from public.workout_logs where user_id = '00000000-0000-4000-a000-0000000000a8'
                    and (discomfort_areas <> '{}' or discomfort_note is not null)));
  perform pg_temp.check('W6b se conservan estado declarado y notas del entrenamiento (no son datos de salud del cuestionario)',
    (select readiness = 3 and fatigue = 2 and notes = 'nota libre de Ana'
       from public.workout_logs where id = '00000000-0000-4000-a000-0000000e0001'));
  perform pg_temp.check('W7 no se borran la cuenta, el perfil, las rutinas ni las medidas',
    exists (select 1 from public.profiles where id = '00000000-0000-4000-a000-0000000000a8' and full_name = 'Ana Consent')
    and (select count(*) from public.routines where user_id = '00000000-0000-4000-a000-0000000000a8') = 1
    and (select count(*) from public.body_metrics where user_id = '00000000-0000-4000-a000-0000000000a8') = 1
    and (select count(*) from public.body_measurements where user_id = '00000000-0000-4000-a000-0000000000a8') = 1);
  perform pg_temp.check('W8 la instantánea de la publicación pierde embarazo, lesiones y condiciones y conserva el resto',
    (select creator_snapshot = '{"edad":"30-34","nivel":"principiante"}'::jsonb from public.routine_publications
      where id = '00000000-0000-4000-a000-0000000c0a01'));

  v_st := public.my_consent_status();
  perform pg_temp.check('W9 el estado muestra el consentimiento retirado y la fecha de retiro',
    not (v_st ->> 'health_consent')::boolean and v_st ->> 'health_withdrawn_at' is not null
    and v_st ->> 'health_consent_at' is null and v_st ->> 'policy_version' = '2027-03-01', v_st::text);
  perform pg_temp.check('W10 el retiro queda registrado con la versión que se retiraba',
    exists (select 1 from public.consent_records c where c.kind = 'health_data' and c.action = 'withdraw'
            and c.version = '2026-12-21' and c.recorded_at = now()));
  perform pg_temp.check('W10b retirar no borra la aceptación de la política ni los registros previos',
    (select count(*) from public.consent_records where kind = 'privacy_policy') = 2
    and (select count(*) from public.consent_records where kind = 'health_data' and action = 'accept') = 1);

  -- Idempotente: un segundo retiro no falla ni agrega otro registro de retiro.
  select count(*) into v_rec from public.consent_records where action = 'withdraw';
  perform pg_temp.check('W11 un segundo retiro no falla',
    pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = 'ok');
  perform pg_temp.check('W11b un segundo retiro no duplica el registro de retiro',
    (select count(*) from public.consent_records where action = 'withdraw') = v_rec and v_rec = 1);
end;
$$;

-- Auditoría: hay constancia del retiro y NO contiene datos de salud (ni el valor de las notas).
select pg_temp.ana();
do $$
declare v_all text;
begin
  perform pg_temp.check('W12 el retiro queda en audit_log',
    exists (select 1 from public.audit_log a where a.owner_id = '00000000-0000-4000-a000-0000000000a8'
            and a.table_name = 'health_consent' and a.old_data ->> 'event' = 'withdraw_health_consent'));
  select string_agg(a.old_data::text || coalesce(a.new_data::text, ''), ' ') into v_all
  from public.audit_log a where a.owner_id = '00000000-0000-4000-a000-0000000000a8';
  perform pg_temp.check('W13 audit_log no contiene los valores de salud borrados',
    v_all not like '%SENTINELA%' and v_all not like '%embarazada%', left(v_all, 200));
end;
$$;

-- Beto no cambió.
select pg_temp.beto();
do $$
begin
  perform pg_temp.check('W14 los datos de salud de Beto siguen intactos',
    (select h.medical_notes = 'NOTA-DE-BETO' and h.consent_health_data and h.sleep_hours = 'entre_7_y_8'
       from public.health_profiles h where h.user_id = '00000000-0000-4000-a000-0000000000b8')
    and (select count(*) from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000b8') = 1
    and (select count(*) from public.exercise_clearances where user_id = '00000000-0000-4000-a000-0000000000b8') = 1
    and (select discomfort_note from public.workout_logs where id = '00000000-0000-4000-a000-0000000e0003') = 'MOLESTIA-DE-BETO'
    and (select creator_snapshot ? 'lesiones' from public.routine_publications where id = '00000000-0000-4000-a000-0000000c0b01'));
  perform pg_temp.check('W15 Beto no ve el retiro de Ana',
    (select count(*) from public.consent_records where action = 'withdraw') = 0);
end;
$$;

select pg_temp.admin();
select pg_temp.check('W7b la cuenta de Ana sigue existiendo tras el retiro',
  exists (select 1 from auth.users where id = '00000000-0000-4000-a000-0000000000a8'));

-- Ana vuelve a consentir: se registra un nuevo consentimiento y el estado vuelve a ser verdadero.
select pg_temp.ana();
do $$
declare v_st jsonb;
begin
  perform public.save_onboarding(jsonb_build_object('consent_health_data', true, 'consent_health_version', '2027-03-01'));
  v_st := public.my_consent_status();
  perform pg_temp.check('W16 al consentir de nuevo el estado vuelve a verdadero con la versión nueva',
    (v_st ->> 'health_consent')::boolean and v_st ->> 'health_consent_version' = '2027-03-01'
    and v_st ->> 'health_withdrawn_at' is null, v_st::text);
  perform pg_temp.check('W17 hay dos consentimientos y un retiro en el historial',
    (select count(*) from public.consent_records where kind = 'health_data' and action = 'accept') = 2
    and (select count(*) from public.consent_records where kind = 'health_data' and action = 'withdraw') = 1);
  perform pg_temp.check('W18 las lesiones borradas NO reaparecen',
    (select count(*) from public.injury_records) = 0);
end;
$$;

-- =====================================================================================
-- E. Exportación
-- =====================================================================================
do $$
declare v_e jsonb;
begin
  v_e := public.export_my_data();
  perform pg_temp.check('E1 la exportación incluye el historial de consentimientos (solo el propio, sin user_id)',
    jsonb_array_length(v_e -> 'consent_records') = 5
    and not exists (select 1 from jsonb_array_elements(v_e -> 'consent_records') x where x ? 'user_id')
    and exists (select 1 from jsonb_array_elements(v_e -> 'consent_records') x
                where x ->> 'kind' = 'privacy_policy' and x ->> 'version' = '2027-03-01' and x ? 'recorded_at'),
    jsonb_array_length(v_e -> 'consent_records')::text);
  perform pg_temp.check('E2 la exportación incluye la versión y la fecha del consentimiento de salud',
    v_e -> 'health_profile' ->> 'consent_health_version' = '2027-03-01' and v_e -> 'health_profile' ->> 'consent_at' is not null);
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
    raise exception E'Pruebas del consentimiento que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas del consentimiento de salud y la política de privacidad superadas' as resultado;
rollback;
